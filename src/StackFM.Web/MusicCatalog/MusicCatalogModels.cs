namespace StackFM.Web.MusicCatalog;

public sealed record CatalogVibe(
    string VibeKey,
    string DisplayName,
    int TrackCount,
    bool HasCover,
    string? CoverPath,
    IReadOnlyList<CatalogTrack> Tracks);

public sealed record CatalogTrack(
    string Id,
    string VibeKey,
    string Title,
    string FileName,
    string FullPath,
    string StreamUrl);

public sealed class MusicCatalogSnapshot
{
    public static readonly MusicCatalogSnapshot Empty = new(
        new Dictionary<string, CatalogVibe>(StringComparer.OrdinalIgnoreCase),
        new Dictionary<string, CatalogTrack>(StringComparer.Ordinal));

    public MusicCatalogSnapshot(
        IReadOnlyDictionary<string, CatalogVibe> vibesByKey,
        IReadOnlyDictionary<string, CatalogTrack> tracksById)
    {
        VibesByKey = vibesByKey;
        TracksById = tracksById;
    }

    public IReadOnlyDictionary<string, CatalogVibe> VibesByKey { get; }

    public IReadOnlyDictionary<string, CatalogTrack> TracksById { get; }
}
