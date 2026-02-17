using Microsoft.Extensions.Options;

namespace StackFM.Web.MusicCatalog;

public sealed class MusicCatalogService : IHostedService, IDisposable
{
    private readonly object _sync = new();
    private readonly IWebHostEnvironment _environment;
    private readonly ILogger<MusicCatalogService> _logger;
    private readonly IOptions<MusicCatalogOptions> _options;

    private MusicCatalogSnapshot _snapshot = MusicCatalogSnapshot.Empty;
    private FileSystemWatcher? _fileSystemWatcher;
    private Timer? _watcherDebounceTimer;
    private string _musicRootPath = string.Empty;

    public MusicCatalogService(
        IWebHostEnvironment environment,
        ILogger<MusicCatalogService> logger,
        IOptions<MusicCatalogOptions> options)
    {
        _environment = environment;
        _logger = logger;
        _options = options;
    }

    public IReadOnlyList<CatalogVibe> GetVibes()
    {
        return _snapshot.VibesByKey.Values.ToArray();
    }

    public bool TryGetVibe(string vibeKey, out CatalogVibe vibe)
    {
        return _snapshot.VibesByKey.TryGetValue(vibeKey, out vibe!);
    }

    public bool TryGetTrack(string trackId, out CatalogTrack track)
    {
        return _snapshot.TracksById.TryGetValue(trackId, out track!);
    }

    public Task StartAsync(CancellationToken cancellationToken)
    {
        _musicRootPath = ResolveMusicRootPath();
        Directory.CreateDirectory(_musicRootPath);

        RescanInternal();

        if (_environment.IsDevelopment())
        {
            StartFileSystemWatcher();
        }

        return Task.CompletedTask;
    }

    public Task StopAsync(CancellationToken cancellationToken)
    {
        DisposeWatcher();
        return Task.CompletedTask;
    }

    public void Dispose()
    {
        DisposeWatcher();
    }

    private string ResolveMusicRootPath()
    {
        var configuredPath = Environment.GetEnvironmentVariable("STACKFM_MUSIC_ROOT");
        if (string.IsNullOrWhiteSpace(configuredPath))
        {
            configuredPath = _options.Value.MusicRoot;
        }

        configuredPath = string.IsNullOrWhiteSpace(configuredPath) ? "./Music" : configuredPath;

        var rootedPath = Path.IsPathRooted(configuredPath)
            ? configuredPath
            : Path.Combine(_environment.ContentRootPath, configuredPath);

        return Path.GetFullPath(rootedPath);
    }

    private void StartFileSystemWatcher()
    {
        _watcherDebounceTimer = new Timer(_ => TriggerRescanFromWatcher(), null, Timeout.Infinite, Timeout.Infinite);

        _fileSystemWatcher = new FileSystemWatcher(_musicRootPath)
        {
            IncludeSubdirectories = true,
            NotifyFilter = NotifyFilters.FileName | NotifyFilters.DirectoryName | NotifyFilters.LastWrite,
            EnableRaisingEvents = true
        };

        _fileSystemWatcher.Created += OnFileSystemChanged;
        _fileSystemWatcher.Changed += OnFileSystemChanged;
        _fileSystemWatcher.Deleted += OnFileSystemChanged;
        _fileSystemWatcher.Renamed += OnFileSystemRenamed;

        _logger.LogInformation("Development watcher enabled for music catalog at {MusicRootPath}.", _musicRootPath);
    }

    private void OnFileSystemChanged(object sender, FileSystemEventArgs eventArgs)
    {
        if (!IsRelevantCatalogPath(eventArgs.FullPath))
        {
            return;
        }

        _watcherDebounceTimer?.Change(TimeSpan.FromMilliseconds(750), Timeout.InfiniteTimeSpan);
    }

    private void OnFileSystemRenamed(object sender, RenamedEventArgs eventArgs)
    {
        if (!IsRelevantCatalogPath(eventArgs.FullPath) && !IsRelevantCatalogPath(eventArgs.OldFullPath))
        {
            return;
        }

        _watcherDebounceTimer?.Change(TimeSpan.FromMilliseconds(750), Timeout.InfiniteTimeSpan);
    }

    private static bool IsRelevantCatalogPath(string path)
    {
        var fileName = Path.GetFileName(path);
        if (string.IsNullOrWhiteSpace(fileName))
        {
            return true;
        }

        return fileName.EndsWith(".mp3", StringComparison.OrdinalIgnoreCase)
               || fileName.Equals("cover.jpg", StringComparison.OrdinalIgnoreCase);
    }

    private void TriggerRescanFromWatcher()
    {
        try
        {
            RescanInternal();
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Catalog rescan triggered by FileSystemWatcher failed.");
        }
    }

    private void RescanInternal()
    {
        lock (_sync)
        {
            _snapshot = MusicCatalogScanner.Scan(_musicRootPath);
        }

        _logger.LogInformation(
            "Music catalog scan complete. Root={MusicRootPath}, Vibes={VibeCount}, Tracks={TrackCount}",
            _musicRootPath,
            _snapshot.VibesByKey.Count,
            _snapshot.TracksById.Count);
    }

    private void DisposeWatcher()
    {
        if (_fileSystemWatcher is not null)
        {
            _fileSystemWatcher.EnableRaisingEvents = false;
            _fileSystemWatcher.Dispose();
            _fileSystemWatcher = null;
        }

        _watcherDebounceTimer?.Dispose();
        _watcherDebounceTimer = null;
    }
}
