namespace StackFM.Web.MusicCatalog;

public sealed record VibeResponse(
    string VibeKey,
    string DisplayName,
    int TrackCount,
    string? CoverUrl);

public sealed record TrackResponse(
    string Id,
    string Title,
    string StreamUrl);
