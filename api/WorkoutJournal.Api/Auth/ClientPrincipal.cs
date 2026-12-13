using System.Text.Json;
using System.Text.Json.Serialization;

namespace WorkoutJournal.Api.Auth;

/// <summary>User identity injected by Static Web Apps in the x-ms-client-principal header.</summary>
public sealed class ClientPrincipal
{
    public const string HeaderName = "x-ms-client-principal";

    [JsonPropertyName("identityProvider")] public string IdentityProvider { get; set; } = "";
    [JsonPropertyName("userId")] public string UserId { get; set; } = "";
    [JsonPropertyName("userDetails")] public string UserDetails { get; set; } = "";
    [JsonPropertyName("userRoles")] public List<string> UserRoles { get; set; } = new();

    public static ClientPrincipal? Parse(string? headerValue)
    {
        if (string.IsNullOrWhiteSpace(headerValue)) return null;
        try
        {
            var bytes = Convert.FromBase64String(headerValue);
            var p = JsonSerializer.Deserialize<ClientPrincipal>(bytes);
            return p is { UserId.Length: > 0 } ? p : null;
        }
        catch (Exception e) when (e is FormatException or JsonException)
        {
            return null;
        }
    }

    public bool IsInRole(string role) => UserRoles.Contains(role, StringComparer.OrdinalIgnoreCase);
}
