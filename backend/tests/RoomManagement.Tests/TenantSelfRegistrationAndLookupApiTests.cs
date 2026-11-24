using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using RoomManagement.Domain;
using RoomManagement.Domain.Constants;
using RoomManagement.Domain.Entities;

namespace RoomManagement.Tests;

public sealed class TenantSelfRegistrationAndLookupApiTests
{
    [Fact]
    public async Task Legacy_otp_endpoints_return_410_gone()
    {
        await using var factory = new ApiFactory();
        using var client = factory.CreateClient();

        Assert.Equal(HttpStatusCode.Gone, (await client.PostAsJsonAsync("/api/auth/tenant-registration/check", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.Gone, (await client.PostAsJsonAsync("/api/auth/tenant-registration/request-otp", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.Gone, (await client.PostAsJsonAsync("/api/auth/tenant-registration/verify-otp", new { })).StatusCode);
    }

    [SqlServerFact]
    public async Task Tenant_is_created_only_after_email_verification_and_can_login_without_admin_approval()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var otp = new TestRegistrationOtpSender();
        await using var factory = otp.CreateSqlFactory(database);
        using var client = factory.CreateClient();
        const string email = "tenant@example.test";
        var request = new
        {
            fullName = "Trần Thị Bình",
            phoneNumber = "0912345678",
            citizenId = "079201099988",
            dateOfBirth = "1999-05-20",
            address = "Quận 1, TP.HCM",
            email = (string?)email,
            password = "Secret123!",
            confirmPassword = "Secret123!"
        };
        var challengeId = await otp.RequestAsync(client, email, UserRoles.Tenant);
        using var missingEmail = await TestRegistrationOtpSender.CompleteAsync(
            client, UserRoles.Tenant, request with { email = null }, challengeId, otp.CodeFor(email));
        Assert.Equal(HttpStatusCode.BadRequest, missingEmail.StatusCode);
        await using var db = database.CreateContext();
        Assert.False(await db.Users.AnyAsync());
        Assert.False(await db.TenantProfiles.AnyAsync());

        var credentials = new
        {
            userNameOrEmail = "0912345678",
            password = "Secret123!"
        };
        using var beforeVerification = await client.PostAsJsonAsync("/api/auth/login", credentials);
        Assert.Equal(HttpStatusCode.Unauthorized, beforeVerification.StatusCode);
        using var reg = await TestRegistrationOtpSender.CompleteAsync(
            client, UserRoles.Tenant, request, challengeId, otp.CodeFor(email));
        Assert.Equal(HttpStatusCode.Created, reg.StatusCode);
        var user = await db.Users.SingleAsync();
        Assert.Equal(UserRoles.Tenant, user.Role);
        Assert.Equal(ApprovalStatuses.Approved, user.ApprovalStatus);
        Assert.True(user.IsActive);
        Assert.NotNull(user.EmailVerifiedAt);
        Assert.Equal(user.Id, (await db.TenantProfiles.SingleAsync()).UserId);
        var login = await client.PostAsJsonAsync("/api/auth/login", credentials);
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        var token = (await login.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("accessToken").GetString();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        var me = await client.GetAsync("/api/me/profile");
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
        var meJson = await me.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Trần Thị Bình", meJson.GetProperty("data").GetProperty("fullName").GetString());
        Assert.Equal(IdentityVerificationStatuses.Unverified, meJson.GetProperty("data").GetProperty("identityVerificationStatus").GetString());

        // Duplicate registration with same phone or CCCD returns unified 409 conflict
        var dup = await otp.RegisterTenantAsync(client, "other@example.test", new
        {
            fullName = "Other",
            phoneNumber = "0912345678",
            citizenId = "079201099988",
            dateOfBirth = "1999-05-20",
            address = "Quận 1",
            email = "other@example.test",
            password = "Secret123!",
            confirmPassword = "Secret123!"
        });
        Assert.Equal(HttpStatusCode.Conflict, dup.StatusCode);
        var dupJson = await dup.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("REGISTRATION_CONFLICT", dupJson.GetProperty("code").GetString());
    }

    [Fact]
    public async Task Admin_can_lock_unlock_and_soft_delete_tenant_while_landlord_cannot()
    {
        await using var factory = new ApiFactory();
        var admin = factory.Store.AddUser(UserRoles.Admin);
        var landlord = factory.Store.AddUser(UserRoles.Landlord);
        var tenant = factory.Store.AddUser(UserRoles.Tenant);

        using var client = factory.CreateClient();

        // Landlord cannot access admin user lifecycle endpoints
        await SignInAsync(client, landlord);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsync($"/api/admin/users/{tenant.Id}/lock", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.DeleteAsync($"/api/admin/users/{tenant.Id}")).StatusCode);

        // Admin can lock, unlock, and soft-delete tenant
        await SignInAsync(client, admin);
        var lockResp = await client.PostAsync($"/api/admin/users/{tenant.Id}/lock", null);
        Assert.Equal(HttpStatusCode.OK, lockResp.StatusCode);
        Assert.False(tenant.IsActive);

        var unlockResp = await client.PostAsync($"/api/admin/users/{tenant.Id}/unlock", null);
        Assert.Equal(HttpStatusCode.OK, unlockResp.StatusCode);
        Assert.True(tenant.IsActive);

        var delResp = await client.DeleteAsync($"/api/admin/users/{tenant.Id}");
        Assert.Equal(HttpStatusCode.OK, delResp.StatusCode);
        Assert.False(tenant.IsActive);
        Assert.NotNull(tenant.DeletedAt);
    }

    private static async Task SignInAsync(HttpClient client, AppUser user)
    {
        var response = await client.PostAsJsonAsync("/api/auth/login", new
        {
            userNameOrEmail = user.UserName,
            password = TestUserStore.Password
        });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var json = await response.Content.ReadFromJsonAsync<JsonElement>();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue(
            "Bearer", json.GetProperty("accessToken").GetString());
    }

}
