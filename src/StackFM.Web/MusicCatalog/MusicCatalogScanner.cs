using System.Security.Cryptography;
using System.Text;

namespace StackFM.Web.MusicCatalog;

public static class MusicCatalogScanner
{
    public static MusicCatalogSnapshot Scan(string musicRootPath)
    {
        var vibes = new Dictionary<string, CatalogVibe>(StringComparer.OrdinalIgnoreCase);
        var tracksById = new Dictionary<string, CatalogTrack>(StringComparer.Ordinal);

        if (!Directory.Exists(musicRootPath))
        {
            return new MusicCatalogSnapshot(vibes, tracksById);
        }

        foreach (var vibeDirectory in Directory
                     .GetDirectories(musicRootPath)
                     .OrderBy(path => Path.GetFileName(path), StringComparer.OrdinalIgnoreCase))
        {
            var vibeKey = Path.GetFileName(vibeDirectory);
            if (string.IsNullOrWhiteSpace(vibeKey))
            {
                continue;
            }

            var trackFiles = Directory
                .EnumerateFiles(vibeDirectory, "*", SearchOption.TopDirectoryOnly)
                .Where(path => Path.GetExtension(path).Equals(".mp3", StringComparison.OrdinalIgnoreCase))
                .OrderBy(path => Path.GetFileName(path), StringComparer.OrdinalIgnoreCase)
                .ToArray();

            var tracks = new List<CatalogTrack>(trackFiles.Length);
            foreach (var trackFile in trackFiles)
            {
                var fileName = Path.GetFileName(trackFile);
                if (string.IsNullOrWhiteSpace(fileName))
                {
                    continue;
                }

                var idSource = $"{vibeKey}/{fileName}";
                var id = CreateStableTrackId(idSource);

                var track = new CatalogTrack(
                    id,
                    vibeKey,
                    CreateDisplayName(Path.GetFileNameWithoutExtension(fileName)),
                    fileName,
                    trackFile,
                    $"/api/tracks/{id}/stream");

                tracks.Add(track);
                tracksById[id] = track;
            }

            var coverPath = Path.Combine(vibeDirectory, "cover.jpg");
            var hasCover = File.Exists(coverPath);
            var vibe = new CatalogVibe(
                vibeKey,
                CreateDisplayName(vibeKey),
                tracks.Count,
                hasCover,
                hasCover ? coverPath : null,
                tracks);

            vibes[vibeKey] = vibe;
        }

        return new MusicCatalogSnapshot(vibes, tracksById);
    }

    private static string CreateStableTrackId(string value)
    {
        var hashBytes = SHA256.HashData(Encoding.UTF8.GetBytes(value));
        return Convert.ToBase64String(hashBytes)
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');
    }

    private static string CreateDisplayName(string rawValue)
    {
        if (string.IsNullOrWhiteSpace(rawValue))
        {
            return rawValue;
        }

        var parts = rawValue
            .Replace('-', ' ')
            .Replace('_', ' ')
            .Split(' ', StringSplitOptions.RemoveEmptyEntries);

        if (parts.Length == 0)
        {
            return rawValue;
        }

        return string.Join(' ', parts.Select(CapitalizeWord));
    }

    private static string CapitalizeWord(string value)
    {
        if (value.Length == 0)
        {
            return value;
        }

        if (value.Length == 1)
        {
            return value.ToUpperInvariant();
        }

        return char.ToUpperInvariant(value[0]) + value[1..].ToLowerInvariant();
    }
}
