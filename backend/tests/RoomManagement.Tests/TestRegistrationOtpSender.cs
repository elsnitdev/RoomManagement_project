using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using RoomManagement.Business.Interfaces;
using RoomManagement.Domain;

namespace RoomManagement.Tests;

internal sealed class TestRegistrationOtpSender : IEmailOtpSender
{
    private readonly ConcurrentDictionary<string, string> codes = new(StringComparer.OrdinalIgnoreCase);
    public bool Accept { get; set; } = true;

    public Task<bool> SendAsync(string email, string code, TimeSpan lifetime, CancellationToken cancellationToken)
    {
        codes[email] = code;
        return Task.FromResult(Accept);
    }

    public string CodeFor(string email) => codes[email];

    public async Task<Guid> RequestAsync(HttpClient client, string email, string role)
    {
        using var response = await client.PostAsJsonAsync("/api/auth/registration-email/request", new { email, role });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var result = await response.Content.ReadFromJsonAsync<JsonElement>();
        return result.GetProperty("data").GetProperty("challengeId").GetGuid();
    }

    public async Task<HttpResponseMessage> RegisterTenantAsync<T>(HttpClient client, string email, T request)
    {
        var challengeId = await RequestAsync(client, email, UserRoles.Tenant);
        return await CompleteAsync(client, UserRoles.Tenant, request, challengeId, CodeFor(email));
    }

    public static Task<HttpResponseMessage> CompleteAsync<T>(
        HttpClient client, string role, T request, Guid challengeId, string code)
    {
        var body = JsonSerializer.SerializeToNode(request, JsonSerializerOptions.Web)!.AsObject();
        body["challengeId"] = challengeId;
        body["code"] = code;
        var route = role == UserRoles.Tenant ? "register-tenant" : "register-landlord";
        return client.PostAsJsonAsync($"/api/auth/{route}", body);
    }

    public WebApplicationFactory<Program> CreateSqlFactory(SqlServerDatabase database, TimeProvider? clock = null) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("ConnectionStrings:RoomManagement", database.ConnectionString);
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["ConnectionStrings:RoomManagement"] = database.ConnectionString,
                    ["InitialAdmin:Password"] = "",
                    ["Jwt:Issuer"] = "RoomManagement.Tests",
                    ["Jwt:Audience"] = "RoomManagement.Tests.Client",
                    ["Jwt:SigningKey"] = ApiFactory.SigningKey,
                    ["Jwt:AccessTokenMinutes"] = "15"
                }));
            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<IHostedService>();
                services.RemoveAll<IEmailOtpSender>();
                services.AddSingleton<IEmailOtpSender>(this);
                if (clock is not null)
                {
                    services.RemoveAll<TimeProvider>();
                    services.AddSingleton(clock);
                }
            });
        });
}
