using System.Text.Json.Serialization;
using Microsoft.Net.Http.Headers;
using StackFM.Web.MusicCatalog;

var builder = WebApplication.CreateBuilder(args);

builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull;
});

builder.Services.Configure<MusicCatalogOptions>(builder.Configuration.GetSection(MusicCatalogOptions.SectionName));
builder.Services.AddSingleton<MusicCatalogService>();
builder.Services.AddHostedService(serviceProvider => serviceProvider.GetRequiredService<MusicCatalogService>());

var app = builder.Build();

app.UseDefaultFiles();
app.UseStaticFiles();

var api = app.MapGroup("/api");

api.MapGet("/vibes", (MusicCatalogService catalog) =>
{
    var vibes = catalog
        .GetVibes()
        .OrderBy(vibe => vibe.DisplayName, StringComparer.OrdinalIgnoreCase)
        .Select(vibe => new VibeResponse(
            vibe.VibeKey,
            vibe.DisplayName,
            vibe.TrackCount,
            vibe.HasCover ? $"/api/vibes/{Uri.EscapeDataString(vibe.VibeKey)}/cover" : null));

    return Results.Ok(vibes);
});

api.MapGet("/vibes/{vibeKey}/tracks", (string vibeKey, MusicCatalogService catalog) =>
{
    if (!catalog.TryGetVibe(vibeKey, out var vibe))
    {
        return Results.NotFound();
    }

    var tracks = vibe.Tracks
        .OrderBy(track => track.Title, StringComparer.OrdinalIgnoreCase)
        .Select(track => new TrackResponse(track.Id, track.Title, track.StreamUrl));

    return Results.Ok(tracks);
});

api.MapGet("/tracks/{id}/stream", (string id, MusicCatalogService catalog, HttpContext httpContext) =>
{
    if (!catalog.TryGetTrack(id, out var track))
    {
        return Results.NotFound();
    }

    httpContext.Response.Headers[HeaderNames.CacheControl] = "public,max-age=31536000,immutable";
    return Results.File(track.FullPath, contentType: "audio/mpeg", enableRangeProcessing: true);
});

api.MapGet("/vibes/{vibeKey}/cover", (string vibeKey, MusicCatalogService catalog, HttpContext httpContext) =>
{
    if (!catalog.TryGetVibe(vibeKey, out var vibe) || !vibe.HasCover || string.IsNullOrWhiteSpace(vibe.CoverPath))
    {
        return Results.NotFound();
    }

    httpContext.Response.Headers[HeaderNames.CacheControl] = "public,max-age=86400";
    return Results.File(vibe.CoverPath, contentType: "image/jpeg", enableRangeProcessing: true);
});

var webRootPath = app.Environment.WebRootPath ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot");
var indexFilePath = Path.Combine(webRootPath, "index.html");

if (File.Exists(indexFilePath))
{
    app.MapFallbackToFile("index.html");
}
else
{
    app.MapGet("/", () => Results.Text("StackFM backend is running. Build the frontend to serve the SPA."));
}

app.Run();
