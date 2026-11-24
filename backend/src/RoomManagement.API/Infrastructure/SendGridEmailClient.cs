using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;

namespace RoomManagement.API.Infrastructure;

public sealed class SendGridEmailClient(IHttpClientFactory clients, IConfiguration configuration)
{
    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(configuration["SendGrid:ApiKey"]) &&
        !string.IsNullOrWhiteSpace(configuration["SendGrid:FromEmail"]);

    public async Task<HttpStatusCode> SendAsync(string email, string subject, string text, CancellationToken ct,
        string? html = null, Guid? notificationId = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.sendgrid.com/v3/mail/send");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", configuration["SendGrid:ApiKey"]);
        var personalization = new Dictionary<string, object> { ["to"] = new[] { new { email } } };
        if (notificationId is { } id)
            personalization["custom_args"] = new { notification_id = id.ToString("N") };
        var content = new List<object> { new { type = "text/plain", value = text } };
        if (html is not null)
            content.Add(new { type = "text/html", value = html });

        request.Content = JsonContent.Create(new
        {
            personalizations = new[] { personalization },
            from = new
            {
                email = configuration["SendGrid:FromEmail"],
                name = configuration["SendGrid:FromName"] ?? "Nhà Trọ Xanh"
            },
            subject,
            content
        });
        using var response = await clients.CreateClient("NotificationEmail").SendAsync(request, ct);
        return response.StatusCode;
    }
}
