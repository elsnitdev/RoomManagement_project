using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using RoomManagement.Domain;
using RoomManagement.Domain.Constants;
using RoomManagement.Domain.Entities;

namespace RoomManagement.Tests;

public sealed class RegistrationEmailChallengeApiTests
{
    private const string Email = "new-landlord@example.test";
    private const string Password = TestUserStore.Password;

    [SqlServerFact]
    public async Task Resend_rotates_the_code_at_thirty_seconds_and_expiry_starts_at_three_minutes()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var clock = new TestClock();
        var otp = new TestRegistrationOtpSender();
        await using var factory = otp.CreateSqlFactory(database, clock);
        using var client = factory.CreateClient();
        var firstId = await otp.RequestAsync(client, Email, UserRoles.Landlord);
        var firstCode = otp.CodeFor(Email);
        Assert.Matches("^[0-9]{6}$", firstCode);

        clock.Advance(TimeSpan.FromSeconds(29));
        using var tooSoon = await client.PostAsJsonAsync("/api/auth/registration-email/request",
            new { email = Email, role = UserRoles.Landlord });
        Assert.Equal(HttpStatusCode.Conflict, tooSoon.StatusCode);
        Assert.Equal("EMAIL_OTP_COOLDOWN", (await tooSoon.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        Assert.Equal(firstCode, otp.CodeFor(Email));

        clock.Advance(TimeSpan.FromSeconds(1));
        using var resend = await client.PostAsJsonAsync("/api/auth/registration-email/request",
            new { email = Email, role = UserRoles.Landlord });
        Assert.Equal(HttpStatusCode.OK, resend.StatusCode);
        var receipt = (await resend.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data");
        var secondId = receipt.GetProperty("challengeId").GetGuid();
        var secondCode = otp.CodeFor(Email);
        Assert.NotEqual(firstId, secondId);
        Assert.Matches("^[0-9]{6}$", secondCode);
        Assert.NotEqual(firstCode, secondCode);
        Assert.Equal(clock.GetUtcNow().AddSeconds(30), receipt.GetProperty("resendAvailableAt").GetDateTimeOffset());
        Assert.Equal(clock.GetUtcNow().AddMinutes(3), receipt.GetProperty("expiresAt").GetDateTimeOffset());
        Assert.Equal(clock.GetUtcNow(), receipt.GetProperty("serverTime").GetDateTimeOffset());
        using var stale = await TestRegistrationOtpSender.CompleteAsync(
            client, UserRoles.Landlord, Details(Email), firstId, firstCode);
        Assert.Equal(HttpStatusCode.BadRequest, stale.StatusCode);
        using var staleWithNewId = await TestRegistrationOtpSender.CompleteAsync(
            client, UserRoles.Landlord, Details(Email), secondId, firstCode);
        Assert.Equal("EMAIL_OTP_INVALID", (await staleWithNewId.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());

        const string otherEmail = "expires@example.test";
        var otherId = await otp.RequestAsync(client, otherEmail, UserRoles.Landlord);
        clock.Advance(TimeSpan.FromSeconds(179));
        using var stillValid = await TestRegistrationOtpSender.CompleteAsync(
            client, UserRoles.Landlord, Details(Email), secondId, secondCode);
        Assert.Equal(HttpStatusCode.Created, stillValid.StatusCode);

        clock.Advance(TimeSpan.FromSeconds(1));
        using var atExpiry = await TestRegistrationOtpSender.CompleteAsync(
            client, UserRoles.Landlord, Details(otherEmail), otherId, otp.CodeFor(otherEmail));
        Assert.Equal(HttpStatusCode.BadRequest, atExpiry.StatusCode);
        Assert.Equal("EMAIL_OTP_EXPIRED", (await atExpiry.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
    }

    [SqlServerFact]
    public async Task Landlord_is_created_after_otp_and_can_login_only_after_admin_approval()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var otp = new TestRegistrationOtpSender();
        await using var factory = otp.CreateSqlFactory(database);
        using var client = factory.CreateClient();
        await using var db = database.CreateContext();

        using var bypass = await client.PostAsJsonAsync("/api/auth/register-landlord", Details(Email));
        Assert.Equal(HttpStatusCode.BadRequest, bypass.StatusCode);
        var challengeId = await otp.RequestAsync(client, Email, UserRoles.Landlord);
        Assert.False(await db.Users.AnyAsync());
        Assert.False(await db.TenantProfiles.AnyAsync());

        using var registration = await TestRegistrationOtpSender.CompleteAsync(
            client, UserRoles.Landlord, Details(Email), challengeId, otp.CodeFor(Email));
        Assert.Equal(HttpStatusCode.Created, registration.StatusCode);
        var user = await db.Users.AsNoTracking().SingleAsync();
        Assert.NotNull(user.EmailVerifiedAt);
        Assert.Equal(ApprovalStatuses.Pending, user.ApprovalStatus);
        Assert.False(user.IsActive);
        Assert.Equal(HttpStatusCode.Unauthorized, (await LoginAsync(client, Email)).StatusCode);
        using var replay = await TestRegistrationOtpSender.CompleteAsync(
            client, UserRoles.Landlord, Details(Email), challengeId, otp.CodeFor(Email));
        Assert.Equal(HttpStatusCode.BadRequest, replay.StatusCode);

        var admin = new AppUser
        {
            Id = Guid.NewGuid().ToString(), UserName = "test_admin", NormalizedUserName = "TEST_ADMIN",
            Role = UserRoles.Admin, IsActive = true
        };
        admin.PasswordHash = new PasswordHasher<AppUser>().HashPassword(admin, Password);
        db.Users.Add(admin);
        await db.SaveChangesAsync();
        using var adminClient = factory.CreateClient();
        using var adminLogin = await LoginAsync(adminClient, admin.UserName);
        Assert.Equal(HttpStatusCode.OK, adminLogin.StatusCode);
        var token = (await adminLogin.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("accessToken").GetString();
        adminClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var approval = await adminClient.PostAsync($"/api/admin/users/pending-landlords/{user.Id}/approve", null);
        Assert.Equal(HttpStatusCode.OK, approval.StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await LoginAsync(client, Email)).StatusCode);
    }

    [SqlServerFact]
    public async Task Failure_expiry_wrong_codes_and_other_emails_cannot_create_accounts()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var otp = new TestRegistrationOtpSender { Accept = false };
        await using var factory = otp.CreateSqlFactory(database);
        using var client = factory.CreateClient();
        await using var db = database.CreateContext();
        using var deliveryFailed = await client.PostAsJsonAsync("/api/auth/registration-email/request",
            new { email = Email, role = UserRoles.Landlord });
        Assert.Equal(HttpStatusCode.ServiceUnavailable, deliveryFailed.StatusCode);
        var challenges = db.Set<RegistrationEmailChallenge>();
        var failedId = await challenges.Select(c => c.Id).SingleAsync();
        using var unsent = await TestRegistrationOtpSender.CompleteAsync(
            client, UserRoles.Landlord, Details(Email), failedId, otp.CodeFor(Email));
        Assert.Equal(HttpStatusCode.BadRequest, unsent.StatusCode);

        otp.Accept = true;
        await challenges.ExecuteUpdateAsync(setters => setters.SetProperty(c => c.IssuedAt, DateTime.UtcNow.AddMinutes(-11)));
        var id = await otp.RequestAsync(client, Email, UserRoles.Landlord);
        var code = otp.CodeFor(Email);
        using var otherEmail = await TestRegistrationOtpSender.CompleteAsync(
            client, UserRoles.Landlord, Details("different@example.test"), id, code);
        Assert.Equal(HttpStatusCode.BadRequest, otherEmail.StatusCode);
        using var otherRole = await TestRegistrationOtpSender.CompleteAsync(client, UserRoles.Tenant, Details(Email), id, code);
        Assert.Equal(HttpStatusCode.BadRequest, otherRole.StatusCode);
        var wrongCode = code == "000000" ? "111111" : "000000";
        for (var attempt = 0; attempt < 5; attempt++)
        {
            using var wrong = await TestRegistrationOtpSender.CompleteAsync(client, UserRoles.Landlord, Details(Email), id, wrongCode);
            Assert.Equal("EMAIL_OTP_INVALID", (await wrong.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        }
        using var exhausted = await TestRegistrationOtpSender.CompleteAsync(client, UserRoles.Landlord, Details(Email), id, code);
        Assert.Equal("EMAIL_OTP_EXPIRED", (await exhausted.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());

        await challenges.ExecuteUpdateAsync(setters => setters.SetProperty(c => c.IssuedAt, DateTime.UtcNow.AddMinutes(-11)));
        var nextId = await otp.RequestAsync(client, Email, UserRoles.Landlord);
        await challenges.ExecuteUpdateAsync(setters => setters.SetProperty(c => c.IssuedAt, DateTime.UtcNow.AddMinutes(-11)));
        using var expired = await TestRegistrationOtpSender.CompleteAsync(client, UserRoles.Landlord, Details(Email), nextId, otp.CodeFor(Email));
        Assert.Equal("EMAIL_OTP_EXPIRED", (await expired.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        Assert.False(await db.Users.AnyAsync());
        Assert.False(await db.TenantProfiles.AnyAsync());
    }

    [SqlServerFact]
    public async Task Two_verified_emails_competing_for_the_same_profile_create_only_one_account()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var otp = new TestRegistrationOtpSender();
        await using var factory = otp.CreateSqlFactory(database);
        using var client = factory.CreateClient();
        const string otherEmail = "second-applicant@example.test";
        var firstId = await otp.RequestAsync(client, Email, UserRoles.Tenant);
        var secondId = await otp.RequestAsync(client, otherEmail, UserRoles.Tenant);
        await using var db = database.CreateContext();
        Assert.False(await db.Users.AnyAsync());
        var results = await Task.WhenAll(
            TestRegistrationOtpSender.CompleteAsync(client, UserRoles.Tenant, Details(Email), firstId, otp.CodeFor(Email)),
            TestRegistrationOtpSender.CompleteAsync(client, UserRoles.Tenant, Details(otherEmail), secondId, otp.CodeFor(otherEmail)));
        using var winner = Assert.Single(results, response => response.StatusCode == HttpStatusCode.Created);
        using var loser = Assert.Single(results, response => response.StatusCode == HttpStatusCode.Conflict);
        var error = await loser.Content.ReadAsStringAsync();
        Assert.Equal("REGISTRATION_CONFLICT", JsonDocument.Parse(error).RootElement.GetProperty("code").GetString());
        Assert.DoesNotContain(Email, error);
        Assert.DoesNotContain(otherEmail, error);
        var user = await db.Users.SingleAsync();
        Assert.Equal(user.Id, (await db.TenantProfiles.SingleAsync()).UserId);
        Assert.Equal(1, await db.Set<RegistrationEmailChallenge>().CountAsync(c => c.ConsumedAt != null));
    }

    private static object Details(string email) => new
    {
        userName = "new-user", email, password = Password, confirmPassword = Password,
        fullName = "Test User", phoneNumber = "0912345678", citizenId = "012345678901",
        dateOfBirth = "1990-01-01", address = "Test Address"
    };

    private static Task<HttpResponseMessage> LoginAsync(HttpClient client, string login) =>
        client.PostAsJsonAsync("/api/auth/login", new { userNameOrEmail = login, password = Password });

    private sealed class TestClock : TimeProvider
    {
        private DateTimeOffset now = DateTimeOffset.UtcNow;

        public override DateTimeOffset GetUtcNow() => now;

        public void Advance(TimeSpan elapsed) => now += elapsed;
    }
}
