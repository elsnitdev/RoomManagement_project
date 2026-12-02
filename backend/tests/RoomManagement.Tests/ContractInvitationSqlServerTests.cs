using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Collections.Concurrent;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using RoomManagement.Business.Interfaces;
using RoomManagement.Data;
using RoomManagement.Domain;
using RoomManagement.Domain.Entities;
using RoomManagement.Domain.Enums;
using Xunit.Abstractions;

namespace RoomManagement.Tests;

public sealed class ContractInvitationSqlServerTests(ITestOutputHelper output)
{
    [SqlServerFact]
    public Task Invitation_without_rules_or_file_confirms_members_independently_and_waits_for_start_date() =>
        RunInvitationScenarioAsync(2);

    [SqlServerFact]
    public Task Representative_confirmation_activates_immediately_and_counts_only_accepted_members() =>
        RunInvitationScenarioAsync(0);

    [SqlServerFact]
    public Task Resent_invitation_waits_for_current_confirmation_even_after_the_old_deadline() =>
        RunInvitationScenarioAsync(2, testResend: true);

    [SqlServerFact]
    public async Task Active_contract_add_member_sends_invitation_allows_landlord_or_manager_cancel_and_counts_only_after_accept()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var otp = new TestRegistrationOtpSender();
        await using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("ConnectionStrings:RoomManagement", database.ConnectionString);
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(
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
                services.RemoveAll<IObjectStorage>();
                services.AddSingleton<IObjectStorage, TestStorage>();
                services.AddSingleton<IEmailOtpSender>(otp);
            });
        });
        using var client = factory.CreateClient();

        var tenantAccounts = new[]
        {
            (Name: "Người Đại Diện", Phone: "0987654401", Citizen: "079200066601"),
            (Name: "Người Thêm Sau", Phone: "0987654402", Citizen: "079200066602")
        };
        foreach (var tenant in tenantAccounts)
        {
            var email = $"{tenant.Phone}@example.test";
            var response = await otp.RegisterTenantAsync(client, email, new
            {
                fullName = tenant.Name, phoneNumber = tenant.Phone, citizenId = tenant.Citizen,
                email, dateOfBirth = "1998-05-15", address = "TP.HCM",
                password = "Password123!", confirmPassword = "Password123!"
            });
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        }

        var propertyId = Guid.NewGuid();
        var roomId = Guid.NewGuid();
        string ownerId;
        string managerId;
        string[] tenantIds;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<RoomManagementDbContext>();
            var hasher = scope.ServiceProvider.GetRequiredService<Microsoft.AspNetCore.Identity.IPasswordHasher<AppUser>>();
            var owner = new AppUser
            {
                Id = Guid.NewGuid().ToString(), UserName = "activeAddOwner", NormalizedUserName = "ACTIVEADDOWNER",
                Role = UserRoles.Landlord, IsActive = true, LandlordCode = "LI00000002", CreatedAt = DateTime.UtcNow
            };
            owner.PasswordHash = hasher.HashPassword(owner, "Pass123!");
            ownerId = owner.Id;

            var manager = new AppUser
            {
                Id = Guid.NewGuid().ToString(), UserName = "activeAddManager", NormalizedUserName = "ACTIVEADDMANAGER",
                Role = UserRoles.Manager, IsActive = true, LandlordUserId = owner.Id, CreatedAt = DateTime.UtcNow
            };
            manager.PasswordHash = hasher.HashPassword(manager, "Pass123!");
            managerId = manager.Id;

            db.Users.AddRange(owner, manager);
            db.Properties.Add(new Property
            {
                Id = propertyId, OwnerUserId = owner.Id,
                Name = "Khu trọ thêm người", Address = "TP.HCM", CreatedAt = DateTime.UtcNow
            });
            db.PropertyManagerAssignments.Add(new PropertyManagerAssignment
            {
                Id = Guid.NewGuid(), ManagerUserId = manager.Id, PropertyId = propertyId,
                AssignedByUserId = owner.Id, AssignedAt = DateTime.UtcNow
            });
            db.Rooms.Add(new Room
            {
                Id = roomId, PropertyId = propertyId, RoomNumber = "B201",
                MaxOccupants = 2, BasePrice = 3500000, Status = RoomStatus.Available, CreatedAt = DateTime.UtcNow
            });
            await db.SaveChangesAsync();
            tenantIds = await db.Users.Where(x => tenantAccounts.Select(t => t.Phone).Contains(x.PhoneNumber!))
                .OrderBy(x => x.PhoneNumber).Select(x => x.Id).ToArrayAsync();
        }
        Assert.Equal(2, tenantIds.Length);

        // 1. Landlord creates and activates contract with Tenant 1 (with deposit invoice)
        await SignInAsync(client, "activeAddOwner", "Pass123!");
        var start = RoomManagement.Business.Services.VietnamDate.Today;
        var end = new DateOnly(start.Year, start.Month, 1).AddMonths(2).AddDays(-1);
        var create = await client.PostAsJsonAsync($"/api/properties/{propertyId}/contracts", new
        {
            roomId, contractCode = "ACT-B201", startDate = start, endDate = end,
            monthlyRent = 3500000, depositAmount = 1000000, tenancyMode = "CoTenancy"
        });
        Assert.Equal(HttpStatusCode.Created, create.StatusCode);
        var createdData = (await create.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data");
        var contractId = createdData.GetProperty("id").GetGuid();
        var depositInvoiceId = createdData.GetProperty("depositInvoiceId").GetGuid();

        var addRep = await client.PostAsJsonAsync($"/api/properties/{propertyId}/contracts/{contractId}/tenants/by-user", new
        {
            userId = tenantIds[0], joinDate = start, isContactPerson = true, role = "ContractParty"
        });
        Assert.Equal(HttpStatusCode.Created, addRep.StatusCode);

        var sent = await client.PostAsync($"/api/properties/{propertyId}/contracts/{contractId}/send-offer", null);
        Assert.Equal(HttpStatusCode.OK, sent.StatusCode);
        var offer = (await sent.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data");
        var version = offer.GetProperty("offerVersion").GetInt32();
        var hash = offer.GetProperty("offerTermsHash").GetString()!;

        await SignInAsync(client, tenantAccounts[0].Phone, "Password123!");
        var confirmRep = await client.PostAsJsonAsync($"/api/me/contracts/{contractId}/confirm", new
        { offerVersion = version, termsHash = hash });
        Assert.Equal(HttpStatusCode.OK, confirmRep.StatusCode);
        Assert.Equal("Active", (await confirmRep.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").GetProperty("status").GetString());

        // 2. Landlord adds Tenant 2 to Active contract -> invitation sent automatically, not officially counted yet
        await SignInAsync(client, "activeAddOwner", "Pass123!");
        var addSecond = await client.PostAsJsonAsync($"/api/properties/{propertyId}/contracts/{contractId}/tenants/by-user", new
        {
            userId = tenantIds[1], joinDate = start, isContactPerson = false, role = "ContractParty"
        });
        Assert.Equal(HttpStatusCode.Created, addSecond.StatusCode);
        var secondLink = (await addSecond.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data");
        var secondLinkId = secondLink.GetProperty("id").GetGuid();
        Assert.Equal(JsonValueKind.Null, secondLink.GetProperty("invitationAcceptedOfferVersion").ValueKind);

        var detailPending = (await client.GetFromJsonAsync<JsonElement>($"/api/properties/{propertyId}/contracts/{contractId}")).GetProperty("data");
        Assert.Equal(1, detailPending.GetProperty("currentOccupantCount").GetInt32());
        Assert.Equal(1, detailPending.GetProperty("memberCount").GetInt32());
        Assert.Equal(2, detailPending.GetProperty("tenants").GetArrayLength());

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<RoomManagementDbContext>();
            var inviteNotif = await db.UserNotifications.SingleOrDefaultAsync(x =>
                x.ContractId == contractId && x.UserId == tenantIds[1] && x.Type == "ContractInvitation");
            Assert.NotNull(inviteNotif);
            Assert.Equal(ownerId, inviteNotif!.ActorUserId);
        }

        // 2b. Unconfirmed Tenant 2 MUST NOT see invoices or submit payment requests before accepting
        await SignInAsync(client, tenantAccounts[1].Phone, "Password123!");
        var invoicesBeforeAccept = await client.GetFromJsonAsync<JsonElement>("/api/me/invoices");
        Assert.Empty(invoicesBeforeAccept.GetProperty("data").EnumerateArray());
        var invoiceDetailBeforeAccept = await client.GetAsync($"/api/me/invoices/{depositInvoiceId}");
        Assert.Equal(HttpStatusCode.NotFound, invoiceDetailBeforeAccept.StatusCode);
        var payBeforeAccept = await client.PostAsJsonAsync($"/api/me/invoices/{depositInvoiceId}/payments", new
        {
            amount = 500000, method = "BankTransfer", paidAt = DateTimeOffset.UtcNow,
            transactionCode = "UNCONFIRMED-PAY-1", note = "Thử thanh toán trước khi duyệt",
            idempotencyKey = Guid.NewGuid()
        });
        Assert.Equal(HttpStatusCode.NotFound, payBeforeAccept.StatusCode);

        // 3. Manager proactively cancels pending invitation -> member removed & cannot join
        await SignInAsync(client, "activeAddManager", "Pass123!");
        var cancelResp = await client.DeleteAsync($"/api/properties/{propertyId}/contracts/{contractId}/tenants/{secondLinkId}");
        Assert.Equal(HttpStatusCode.NoContent, cancelResp.StatusCode);

        var detailAfterCancel = (await client.GetFromJsonAsync<JsonElement>($"/api/properties/{propertyId}/contracts/{contractId}")).GetProperty("data");
        Assert.Equal(1, detailAfterCancel.GetProperty("tenants").GetArrayLength());
        Assert.Equal(1, detailAfterCancel.GetProperty("currentOccupantCount").GetInt32());

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<RoomManagementDbContext>();
            var cancelNotif = await db.UserNotifications.SingleOrDefaultAsync(x =>
                x.ContractId == contractId && x.UserId == tenantIds[1] && x.Type == "ContractInvitationCancelled");
            Assert.NotNull(cancelNotif);
            Assert.Equal(managerId, cancelNotif!.ActorUserId);
        }

        await SignInAsync(client, tenantAccounts[1].Phone, "Password123!");
        var joinAfterCancel = await client.PostAsJsonAsync($"/api/me/contracts/{contractId}/join", new
        { offerVersion = version, termsHash = hash });
        Assert.Equal(HttpStatusCode.NotFound, joinAfterCancel.StatusCode);

        // 4. Manager re-adds Tenant 2 -> Tenant 2 accepts -> officially counted, and cannot be cancelled afterwards
        await SignInAsync(client, "activeAddManager", "Pass123!");
        var reAdd = await client.PostAsJsonAsync($"/api/properties/{propertyId}/contracts/{contractId}/tenants/by-user", new
        {
            userId = tenantIds[1], joinDate = start, isContactPerson = false, role = "ContractParty"
        });
        Assert.Equal(HttpStatusCode.Created, reAdd.StatusCode);
        var reAddedLinkId = (await reAdd.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").GetProperty("id").GetGuid();

        await SignInAsync(client, tenantAccounts[1].Phone, "Password123!");
        var accept = await client.PostAsJsonAsync($"/api/me/contracts/{contractId}/join", new
        { offerVersion = version, termsHash = hash });
        Assert.Equal(HttpStatusCode.OK, accept.StatusCode);

        // 4b. After accepting, Tenant 2 CAN view invoice and declare payment
        var invoicesAfterAccept = await client.GetFromJsonAsync<JsonElement>("/api/me/invoices");
        Assert.Contains(invoicesAfterAccept.GetProperty("data").EnumerateArray(),
            inv => inv.GetProperty("id").GetGuid() == depositInvoiceId);
        var payAfterAccept = await client.PostAsJsonAsync($"/api/me/invoices/{depositInvoiceId}/payments", new
        {
            amount = 500000, method = "BankTransfer", paidAt = DateTimeOffset.UtcNow,
            transactionCode = "CONFIRMED-PAY-1", note = "Thanh toán sau khi đồng ý hợp đồng",
            idempotencyKey = Guid.NewGuid()
        });
        Assert.Equal(HttpStatusCode.Created, payAfterAccept.StatusCode);

        await SignInAsync(client, "activeAddOwner", "Pass123!");
        var detailAccepted = (await client.GetFromJsonAsync<JsonElement>($"/api/properties/{propertyId}/contracts/{contractId}")).GetProperty("data");
        Assert.Equal(2, detailAccepted.GetProperty("currentOccupantCount").GetInt32());
        Assert.Equal(2, detailAccepted.GetProperty("memberCount").GetInt32());

        var cancelAfterAccept = await client.DeleteAsync($"/api/properties/{propertyId}/contracts/{contractId}/tenants/{reAddedLinkId}");
        Assert.Equal(HttpStatusCode.UnprocessableEntity, cancelAfterAccept.StatusCode);
        Assert.Equal("INVITATION_ALREADY_ACCEPTED", (await cancelAfterAccept.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        output.WriteLine("Active contract add -> pending not counted -> manager cancel -> re-add -> tenant accept -> officially counted & cancel blocked: PASSED");
    }

    [SqlServerFact]
    public async Task Any_member_acceptance_activates_immediately_and_pre_active_tenants_can_be_removed()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var otp = new TestRegistrationOtpSender();
        await using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("ConnectionStrings:RoomManagement", database.ConnectionString);
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(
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
                services.RemoveAll<IObjectStorage>();
                services.AddSingleton<IObjectStorage, TestStorage>();
                services.AddSingleton<IEmailOtpSender>(otp);
            });
        });
        using var client = factory.CreateClient();

        var tenantAccounts = new[]
        {
            (Name: "Người Đại Diện", Phone: "0987654501", Citizen: "079200077701"),
            (Name: "Người Thứ Hai", Phone: "0987654502", Citizen: "079200077702")
        };
        foreach (var tenant in tenantAccounts)
        {
            var email = $"{tenant.Phone}@example.test";
            var response = await otp.RegisterTenantAsync(client, email, new
            {
                fullName = tenant.Name, phoneNumber = tenant.Phone, citizenId = tenant.Citizen,
                email, dateOfBirth = "1998-05-15", address = "TP.HCM",
                password = "Password123!", confirmPassword = "Password123!"
            });
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        }

        var propertyId = Guid.NewGuid();
        var roomImmediateId = Guid.NewGuid();
        var roomFutureId = Guid.NewGuid();
        string[] tenantIds;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<RoomManagementDbContext>();
            var hasher = scope.ServiceProvider.GetRequiredService<Microsoft.AspNetCore.Identity.IPasswordHasher<AppUser>>();
            var owner = new AppUser
            {
                Id = Guid.NewGuid().ToString(), UserName = "preActiveOwner", NormalizedUserName = "PREACTIVEOWNER",
                Role = UserRoles.Landlord, IsActive = true, LandlordCode = "LI00000003", CreatedAt = DateTime.UtcNow
            };
            owner.PasswordHash = hasher.HashPassword(owner, "Pass123!");
            db.Users.Add(owner);
            db.Properties.Add(new Property
            {
                Id = propertyId, OwnerUserId = owner.Id,
                Name = "Khu trọ kiểm thử kích hoạt và xóa trước active", Address = "TP.HCM", CreatedAt = DateTime.UtcNow
            });
            db.Rooms.AddRange(
                new Room
                {
                    Id = roomImmediateId, PropertyId = propertyId, RoomNumber = "C101",
                    MaxOccupants = 2, BasePrice = 3000000, Status = RoomStatus.Available, CreatedAt = DateTime.UtcNow
                },
                new Room
                {
                    Id = roomFutureId, PropertyId = propertyId, RoomNumber = "C102",
                    MaxOccupants = 2, BasePrice = 3000000, Status = RoomStatus.Available, CreatedAt = DateTime.UtcNow
                });
            await db.SaveChangesAsync();
            tenantIds = await db.Users.Where(x => tenantAccounts.Select(t => t.Phone).Contains(x.PhoneNumber!))
                .OrderBy(x => x.PhoneNumber).Select(x => x.Id).ToArrayAsync();
        }

        await SignInAsync(client, "preActiveOwner", "Pass123!");
        var today = RoomManagement.Business.Services.VietnamDate.Today;
        var end = new DateOnly(today.Year, today.Month, 1).AddMonths(2).AddDays(-1);

        // Scenario 1: Non-representative accepts first -> Active immediately -> unaccepted rep can be removed & accepted member promoted
        var create1 = await client.PostAsJsonAsync($"/api/properties/{propertyId}/contracts", new
        {
            roomId = roomImmediateId, contractCode = "ACT-ANY-C101", startDate = today, endDate = end,
            monthlyRent = 3000000, depositAmount = 0, tenancyMode = "CoTenancy"
        });
        Assert.Equal(HttpStatusCode.Created, create1.StatusCode);
        var contract1Id = (await create1.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").GetProperty("id").GetGuid();

        var addRep1 = await client.PostAsJsonAsync($"/api/properties/{propertyId}/contracts/{contract1Id}/tenants/by-user", new
        { userId = tenantIds[0], joinDate = today, isContactPerson = true, role = "ContractParty" });
        var rep1LinkId = (await addRep1.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").GetProperty("id").GetGuid();
        var addOther1 = await client.PostAsJsonAsync($"/api/properties/{propertyId}/contracts/{contract1Id}/tenants/by-user", new
        { userId = tenantIds[1], joinDate = today, isContactPerson = false, role = "ContractParty" });
        var other1LinkId = (await addOther1.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").GetProperty("id").GetGuid();

        var send1 = await client.PostAsync($"/api/properties/{propertyId}/contracts/{contract1Id}/send-offer", null);
        Assert.Equal(HttpStatusCode.OK, send1.StatusCode);
        var offer1 = (await send1.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data");
        var v1 = offer1.GetProperty("offerVersion").GetInt32();
        var h1 = offer1.GetProperty("offerTermsHash").GetString()!;

        // Non-representative accepts first via /confirm -> immediately Active!
        await SignInAsync(client, tenantAccounts[1].Phone, "Password123!");
        var confirmByOther = await client.PostAsJsonAsync($"/api/me/contracts/{contract1Id}/confirm", new { offerVersion = v1, termsHash = h1 });
        Assert.Equal(HttpStatusCode.OK, confirmByOther.StatusCode);
        Assert.Equal("Active", (await confirmByOther.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").GetProperty("status").GetString());

        // Landlord removes unaccepted representative on Active contract -> accepted member promoted to contact person
        await SignInAsync(client, "preActiveOwner", "Pass123!");
        var removeUnacceptedRep = await client.DeleteAsync($"/api/properties/{propertyId}/contracts/{contract1Id}/tenants/{rep1LinkId}");
        Assert.Equal(HttpStatusCode.NoContent, removeUnacceptedRep.StatusCode);
        var detail1 = (await client.GetFromJsonAsync<JsonElement>($"/api/properties/{propertyId}/contracts/{contract1Id}")).GetProperty("data");
        var soleMember = Assert.Single(detail1.GetProperty("tenants").EnumerateArray());
        Assert.Equal(other1LinkId, soleMember.GetProperty("id").GetGuid());
        Assert.True(soleMember.GetProperty("isContactPerson").GetBoolean());

        // Scenario 2: Removing tenants in PendingTenantConfirmation and PendingStart
        var futureStart = today.AddDays(3);
        var futureEnd = new DateOnly(futureStart.Year, futureStart.Month, 1).AddMonths(2).AddDays(-1);
        var create2 = await client.PostAsJsonAsync($"/api/properties/{propertyId}/contracts", new
        {
            roomId = roomFutureId, contractCode = "PRE-DEL-C102", startDate = futureStart, endDate = futureEnd,
            monthlyRent = 3000000, depositAmount = 0, tenancyMode = "CoTenancy"
        });
        Assert.Equal(HttpStatusCode.Created, create2.StatusCode);
        var contract2Id = (await create2.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").GetProperty("id").GetGuid();

        var addRep2 = await client.PostAsJsonAsync($"/api/properties/{propertyId}/contracts/{contract2Id}/tenants/by-user", new
        { userId = tenantIds[0], joinDate = futureStart, isContactPerson = true, role = "ContractParty" });
        var rep2LinkId = (await addRep2.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").GetProperty("id").GetGuid();
        var addOther2 = await client.PostAsJsonAsync($"/api/properties/{propertyId}/contracts/{contract2Id}/tenants/by-user", new
        { userId = tenantIds[1], joinDate = futureStart, isContactPerson = false, role = "ContractParty" });
        var other2LinkId = (await addOther2.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").GetProperty("id").GetGuid();

        var send2 = await client.PostAsync($"/api/properties/{propertyId}/contracts/{contract2Id}/send-offer", null);
        Assert.Equal(HttpStatusCode.OK, send2.StatusCode);
        var offer2 = (await send2.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data");
        var v2 = offer2.GetProperty("offerVersion").GetInt32();
        var h2 = offer2.GetProperty("offerTermsHash").GetString()!;

        // Remove representative while PendingTenantConfirmation -> other member promoted, stays PendingTenantConfirmation
        var removeInPendingConfirm = await client.DeleteAsync($"/api/properties/{propertyId}/contracts/{contract2Id}/tenants/{rep2LinkId}");
        Assert.Equal(HttpStatusCode.NoContent, removeInPendingConfirm.StatusCode);
        var detail2AfterFirstDel = (await client.GetFromJsonAsync<JsonElement>($"/api/properties/{propertyId}/contracts/{contract2Id}")).GetProperty("data");
        Assert.Equal("PendingTenantConfirmation", detail2AfterFirstDel.GetProperty("status").GetString());
        var promoted = Assert.Single(detail2AfterFirstDel.GetProperty("tenants").EnumerateArray());
        Assert.Equal(other2LinkId, promoted.GetProperty("id").GetGuid());
        Assert.True(promoted.GetProperty("isContactPerson").GetBoolean());

        // Remaining member accepts -> PendingStart (future startDate)
        await SignInAsync(client, tenantAccounts[1].Phone, "Password123!");
        var joinFuture = await client.PostAsJsonAsync($"/api/me/contracts/{contract2Id}/join", new { offerVersion = v2, termsHash = h2 });
        Assert.Equal(HttpStatusCode.OK, joinFuture.StatusCode);

        // Landlord removes that accepted tenant while still PendingStart (not Active yet) -> reverts to Draft with 0 tenants
        await SignInAsync(client, "preActiveOwner", "Pass123!");
        var detail2PendingStart = (await client.GetFromJsonAsync<JsonElement>($"/api/properties/{propertyId}/contracts/{contract2Id}")).GetProperty("data");
        Assert.Equal("PendingStart", detail2PendingStart.GetProperty("status").GetString());

        var removeInPendingStart = await client.DeleteAsync($"/api/properties/{propertyId}/contracts/{contract2Id}/tenants/{other2LinkId}");
        Assert.Equal(HttpStatusCode.NoContent, removeInPendingStart.StatusCode);

        var detail2Draft = (await client.GetFromJsonAsync<JsonElement>($"/api/properties/{propertyId}/contracts/{contract2Id}")).GetProperty("data");
        Assert.Equal("Draft", detail2Draft.GetProperty("status").GetString());
        Assert.Empty(detail2Draft.GetProperty("tenants").EnumerateArray());

        output.WriteLine("Any-member activation & pre-active tenant removal (PendingTenantConfirmation, PendingStart, Active unaccepted rep): PASSED");
    }

    [SqlServerFact]
    public async Task Pre_active_contract_can_be_edited_with_deposit_member_document_sync_and_auto_activates_on_resend()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var otp = new TestRegistrationOtpSender();
        await using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("ConnectionStrings:RoomManagement", database.ConnectionString);
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(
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
                services.RemoveAll<IObjectStorage>();
                services.AddSingleton<IObjectStorage, TestStorage>();
                services.AddSingleton<IEmailOtpSender>(otp);
            });
        });
        using var client = factory.CreateClient();

        var tenantAccounts = new[]
        {
            (Name: "Khách Sửa 1", Phone: "0987654601", Citizen: "079200088801"),
            (Name: "Khách Sửa 2", Phone: "0987654602", Citizen: "079200088802")
        };
        foreach (var tenant in tenantAccounts)
        {
            var email = $"{tenant.Phone}@example.test";
            var response = await otp.RegisterTenantAsync(client, email, new
            {
                fullName = tenant.Name, phoneNumber = tenant.Phone, citizenId = tenant.Citizen,
                email, dateOfBirth = "1998-05-15", address = "TP.HCM",
                password = "Password123!", confirmPassword = "Password123!"
            });
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        }

        var propertyId = Guid.NewGuid();
        var roomId = Guid.NewGuid();
        string ownerId;
        string[] tenantIds;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<RoomManagementDbContext>();
            var hasher = scope.ServiceProvider.GetRequiredService<Microsoft.AspNetCore.Identity.IPasswordHasher<AppUser>>();
            var owner = new AppUser
            {
                Id = Guid.NewGuid().ToString(), UserName = "editOwner", NormalizedUserName = "EDITOWNER",
                Role = UserRoles.Landlord, IsActive = true, LandlordCode = "LI00000004", CreatedAt = DateTime.UtcNow
            };
            owner.PasswordHash = hasher.HashPassword(owner, "Pass123!");
            ownerId = owner.Id;
            db.Users.Add(owner);
            db.Properties.Add(new Property
            {
                Id = propertyId, OwnerUserId = owner.Id,
                Name = "Khu trọ chỉnh sửa hợp đồng", Address = "TP.HCM", CreatedAt = DateTime.UtcNow
            });
            db.Rooms.Add(new Room
            {
                Id = roomId, PropertyId = propertyId, RoomNumber = "D101",
                MaxOccupants = 2, BasePrice = 3000000, Status = RoomStatus.Available, CreatedAt = DateTime.UtcNow
            });
            await db.SaveChangesAsync();
            tenantIds = await db.Users.Where(x => tenantAccounts.Select(t => t.Phone).Contains(x.PhoneNumber!))
                .OrderBy(x => x.PhoneNumber).Select(x => x.Id).ToArrayAsync();
        }

        await SignInAsync(client, "editOwner", "Pass123!");
        var today = RoomManagement.Business.Services.VietnamDate.Today;
        var initialStart = today.AddDays(2);
        var initialEnd = new DateOnly(initialStart.Year, initialStart.Month, 1).AddMonths(2).AddDays(-1);
        var create = await client.PostAsJsonAsync($"/api/properties/{propertyId}/contracts", new
        {
            roomId, contractCode = "EDIT-D101", startDate = initialStart, endDate = initialEnd,
            monthlyRent = 3000000, depositAmount = 0, tenancyMode = "CoTenancy"
        });
        Assert.Equal(HttpStatusCode.Created, create.StatusCode);
        var contractId = (await create.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").GetProperty("id").GetGuid();
        var path = $"/api/properties/{propertyId}/contracts/{contractId}";

        for (var i = 0; i < tenantIds.Length; i++)
        {
            var add = await client.PostAsJsonAsync($"{path}/tenants/by-user", new
            { userId = tenantIds[i], joinDate = initialStart, isContactPerson = i == 0, role = "ContractParty" });
            Assert.Equal(HttpStatusCode.Created, add.StatusCode);
        }

        // Upload a PDF in Draft
        var pdfBytes = "%PDF-edit-test"u8.ToArray();
        using (var uploadBody = new MultipartFormDataContent())
        {
            uploadBody.Add(new ByteArrayContent(pdfBytes), "file", "hop-dong.pdf");
            var upload = await client.PostAsync($"{path}/documents", uploadBody);
            Assert.Equal(HttpStatusCode.Created, upload.StatusCode);
        }

        // 1. Edit Draft (no invoices yet): shift StartDate +2 days, edit rent -> members' JoinDate synced
        var shiftedStart = initialStart.AddDays(2);
        var shiftedEnd = new DateOnly(shiftedStart.Year, shiftedStart.Month, 1).AddMonths(3).AddDays(-1);
        var editDraft1 = await client.PutAsJsonAsync(path, new
        {
            startDate = shiftedStart, endDate = shiftedEnd, monthlyRent = 3200000,
            depositAmount = 0, paymentDueDay = 7, note = "Sửa lần 1", tenancyMode = "CoTenancy"
        });
        Assert.Equal(HttpStatusCode.OK, editDraft1.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<RoomManagementDbContext>();
            var members = await db.ContractTenants.Where(x => x.ContractId == contractId).ToListAsync();
            Assert.All(members, m => Assert.Equal(shiftedStart, m.JoinDate));
        }

        // 2. Send v1 -> Edit while PendingTenantConfirmation (nobody approved, no invoice) -> Resend v2 (document preserved!) -> Non-rep accepts v2 -> auto PendingStart!
        var send1 = await client.PostAsync($"{path}/send-offer", null);
        Assert.Equal(HttpStatusCode.OK, send1.StatusCode);

        var detailPendingConfirm = (await client.GetFromJsonAsync<JsonElement>(path)).GetProperty("data");
        Assert.True(detailPendingConfirm.GetProperty("canEditTerms").GetBoolean());

        var editPendingConfirm = await client.PutAsJsonAsync(path, new
        {
            startDate = shiftedStart, endDate = shiftedEnd, monthlyRent = 3400000,
            depositAmount = 0, paymentDueDay = 8, note = "Sửa khi chờ xác nhận", tenancyMode = "CoTenancy"
        });
        Assert.Equal(HttpStatusCode.OK, editPendingConfirm.StatusCode);
        Assert.Equal("Draft", (await editPendingConfirm.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").GetProperty("status").GetString());

        var send2 = await client.PostAsync($"{path}/send-offer", null);
        Assert.Equal(HttpStatusCode.OK, send2.StatusCode);
        var offer2 = (await send2.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data");
        var v2 = offer2.GetProperty("offerVersion").GetInt32();
        var h2 = offer2.GetProperty("offerTermsHash").GetString()!;
        Assert.Equal(2, v2);

        // Tenant 2 (non-representative) sees preserved PDF on v2 and accepts -> auto PendingStart (no operator confirm needed!)
        await SignInAsync(client, tenantAccounts[1].Phone, "Password123!");
        var tenantDocsV2 = await client.GetFromJsonAsync<JsonElement>($"/api/me/contracts/{contractId}/documents");
        Assert.Single(tenantDocsV2.GetProperty("data").EnumerateArray());
        var confirmV2 = await client.PostAsJsonAsync($"/api/me/contracts/{contractId}/confirm", new { offerVersion = v2, termsHash = h2 });
        Assert.Equal(HttpStatusCode.OK, confirmV2.StatusCode);
        Assert.Equal("PendingStart", (await confirmV2.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").GetProperty("status").GetString());

        // 3. Once a tenant has confirmed (PendingStart), editing MUST be blocked with CONTRACT_ALREADY_CONFIRMED
        await SignInAsync(client, "editOwner", "Pass123!");
        var detailPendingStart = (await client.GetFromJsonAsync<JsonElement>(path)).GetProperty("data");
        Assert.False(detailPendingStart.GetProperty("canEditTerms").GetBoolean());

        var editConfirmedBlocked = await client.PutAsJsonAsync(path, new
        {
            startDate = today, endDate = shiftedEnd, monthlyRent = 3500000,
            depositAmount = 0, paymentDueDay = 5, note = "Thử sửa sau khi người thuê duyệt", tenancyMode = "CoTenancy"
        });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, editConfirmedBlocked.StatusCode);
        Assert.Equal("CONTRACT_ALREADY_CONFIRMED", (await editConfirmedBlocked.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());

        // 4. Contract with an UNPAID deposit invoice CAN still be edited (and syncs deposit invoice),
        //    but once deposit invoice is Partially Paid or Paid, editing MUST be blocked with CONTRACT_INVOICE_PAID!
        var room2Id = Guid.NewGuid();
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<RoomManagementDbContext>();
            db.Rooms.Add(new Room
            {
                Id = room2Id, PropertyId = propertyId, RoomNumber = "D102",
                MaxOccupants = 2, BasePrice = 3000000, Status = RoomStatus.Available, CreatedAt = DateTime.UtcNow
            });
            await db.SaveChangesAsync();
        }
        var createWithDeposit = await client.PostAsJsonAsync($"/api/properties/{propertyId}/contracts", new
        {
            roomId = room2Id, contractCode = "EDIT-DEP-D102", startDate = initialStart, endDate = initialEnd,
            monthlyRent = 3000000, depositAmount = 1500000, tenancyMode = "CoTenancy"
        });
        Assert.Equal(HttpStatusCode.Created, createWithDeposit.StatusCode);
        var invoicedContractId = (await createWithDeposit.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").GetProperty("id").GetGuid();
        var invoicedPath = $"/api/properties/{propertyId}/contracts/{invoicedContractId}";

        var detailUnpaidDeposit = (await client.GetFromJsonAsync<JsonElement>(invoicedPath)).GetProperty("data");
        Assert.True(detailUnpaidDeposit.GetProperty("canEditTerms").GetBoolean());

        var editUnpaidDepositAllowed = await client.PutAsJsonAsync(invoicedPath, new
        {
            startDate = initialStart, endDate = initialEnd, monthlyRent = 3600000,
            depositAmount = 1800000, paymentDueDay = 5, note = "Sửa khi hóa đơn cọc chưa thanh toán", tenancyMode = "CoTenancy"
        });
        Assert.Equal(HttpStatusCode.OK, editUnpaidDepositAllowed.StatusCode);

        // 5. Record partial/full deposit payment -> canEditTerms becomes false & PUT returns 409 CONTRACT_INVOICE_PAID
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<RoomManagementDbContext>();
            var depInv = await db.Invoices.SingleAsync(x => x.ContractId == invoicedContractId && x.InvoiceType == InvoiceType.Deposit);
            Assert.Equal(1800000m, depInv.TotalAmount);
            db.Payments.Add(new Payment
            {
                Id = Guid.NewGuid(), InvoiceId = depInv.Id, ClaimedAmount = 1800000, VerifiedAmount = 1800000,
                PaymentMethod = PaymentMethod.Cash, Status = PaymentStatus.Success, PaidAt = DateTime.UtcNow,
                VerifiedAt = DateTime.UtcNow, VerifiedByUserId = ownerId, SubmittedByUserId = ownerId,
                IdempotencyKey = "cancel-dep-pay-1", CreatedAt = DateTime.UtcNow
            });
            await db.SaveChangesAsync();
        }

        var detailPaidDeposit = (await client.GetFromJsonAsync<JsonElement>(invoicedPath)).GetProperty("data");
        Assert.False(detailPaidDeposit.GetProperty("canEditTerms").GetBoolean());

        var editPaidBlocked = await client.PutAsJsonAsync(invoicedPath, new
        {
            startDate = initialStart, endDate = initialEnd, monthlyRent = 3700000,
            depositAmount = 1800000, paymentDueDay = 5, note = "Thử sửa sau khi đã thu cọc", tenancyMode = "CoTenancy"
        });
        Assert.Equal(HttpStatusCode.Conflict, editPaidBlocked.StatusCode);
        Assert.Equal("CONTRACT_INVOICE_PAID", (await editPaidBlocked.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());

        // 6. Cancel-with-deposit flow succeeds on paid deposit contract
        var reqCancel = await client.PostAsJsonAsync($"{invoicedPath}/cancel-request", new { reason = "Khách đổi ý trước khi vào ở" });
        Assert.True(reqCancel.StatusCode == HttpStatusCode.OK, $"cancel-request: {reqCancel.StatusCode} {await reqCancel.Content.ReadAsStringAsync()}");
        var compCancel = await client.PostAsJsonAsync($"{invoicedPath}/complete-cancel", new
        {
            depositDisposition = "CancelRefunded", refundAmount = 1800000m, forfeitedAmount = 0m, note = "Hoàn đủ cọc"
        });
        Assert.True(compCancel.StatusCode == HttpStatusCode.OK, $"complete-cancel: {compCancel.StatusCode} {await compCancel.Content.ReadAsStringAsync()}");
        Assert.Equal("Cancelled", (await compCancel.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").GetProperty("status").GetString());
    }

    private async Task RunInvitationScenarioAsync(int startOffsetDays, bool testResend = false)
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var otp = new TestRegistrationOtpSender();
        await using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("ConnectionStrings:RoomManagement", database.ConnectionString);
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(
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
                services.RemoveAll<IObjectStorage>();
                services.AddSingleton<IObjectStorage, TestStorage>();
                services.AddSingleton<IEmailOtpSender>(otp);
            });
        });
        using var client = factory.CreateClient();
        using (var scope = factory.Services.CreateScope())
        {
            var expected = new SqlConnectionStringBuilder(database.ConnectionString);
            var actual = new SqlConnectionStringBuilder(scope.ServiceProvider.GetRequiredService<RoomManagementDbContext>()
                .Database.GetDbConnection().ConnectionString);
            Assert.Equal(expected.DataSource, actual.DataSource);
            Assert.Equal(expected.InitialCatalog, actual.InitialCatalog);
        }

        var tenantAccounts = new[]
        {
            (Name: "Người Đại Diện", Phone: "0987654301", Citizen: "079200055501"),
            (Name: "Người Thứ Hai", Phone: "0987654302", Citizen: "079200055502"),
            (Name: "Người Thứ Ba", Phone: "0987654303", Citizen: "079200055503")
        };
        foreach (var tenant in tenantAccounts)
        {
            var email = $"{tenant.Phone}@example.test";
            var response = await otp.RegisterTenantAsync(client, email, new
            {
                fullName = tenant.Name, phoneNumber = tenant.Phone, citizenId = tenant.Citizen,
                email,
                dateOfBirth = "1997-03-10", address = "TP.HCM", password = "Password123!",
                confirmPassword = "Password123!"
            });
            Assert.True(response.StatusCode == HttpStatusCode.Created,
                $"Registration {tenant.Phone}: {response.StatusCode} {await response.Content.ReadAsStringAsync()}");
        }

        var propertyId = Guid.NewGuid();
        var roomId = Guid.NewGuid();
        Guid? existingRulesId = null;
        string[] tenantIds;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<RoomManagementDbContext>();
            var hasher = scope.ServiceProvider.GetRequiredService<Microsoft.AspNetCore.Identity.IPasswordHasher<AppUser>>();
            var owner = new AppUser
            {
                Id = Guid.NewGuid().ToString(), UserName = "invitationOwner", NormalizedUserName = "INVITATIONOWNER",
                Role = UserRoles.Landlord, IsActive = true, LandlordCode = "LI00000001", CreatedAt = DateTime.UtcNow
            };
            owner.PasswordHash = hasher.HashPassword(owner, "Pass123!");
            db.Users.Add(owner);
            db.Properties.Add(new Property { Id = propertyId, OwnerUserId = owner.Id,
                Name = "Khu trọ không nội quy điện tử", Address = "TP.HCM", CreatedAt = DateTime.UtcNow });
            db.Rooms.Add(new Room { Id = roomId, PropertyId = propertyId, RoomNumber = "A101",
                MaxOccupants = 3, BasePrice = 3000000, Status = RoomStatus.Available, CreatedAt = DateTime.UtcNow });
            if (startOffsetDays == 0)
            {
                existingRulesId = Guid.NewGuid();
                db.ContractRulesVersions.Add(new ContractRulesVersion
                {
                    Id = existingRulesId.Value, PropertyId = propertyId, VersionNumber = 1,
                    Content = "Nội quy cũ", IsActive = true, CreatedByUserId = owner.Id,
                    CreatedAt = DateTime.UtcNow
                });
            }
            await db.SaveChangesAsync();
            tenantIds = await db.Users.Where(x => tenantAccounts.Select(t => t.Phone).Contains(x.PhoneNumber!))
                .OrderBy(x => x.PhoneNumber).Select(x => x.Id).ToArrayAsync();
        }
        Assert.Equal(3, tenantIds.Length);

        await SignInAsync(client, "invitationOwner", "Pass123!");
        var start = RoomManagement.Business.Services.VietnamDate.Today.AddDays(startOffsetDays);
        var end = new DateOnly(start.Year, start.Month, 1).AddMonths(2).AddDays(-1);
        var create = await client.PostAsJsonAsync($"/api/properties/{propertyId}/contracts", new
        {
            roomId, contractCode = "INV-A101", startDate = start, endDate = end,
            monthlyRent = 3000000, depositAmount = 0, tenancyMode = "CoTenancy"
        });
        Assert.True(create.StatusCode == HttpStatusCode.Created,
            $"Create contract: {create.StatusCode} {await create.Content.ReadAsStringAsync()}");
        var created = (await create.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data");
        Assert.Equal("Invitation", created.GetProperty("workflow").GetString());
        var contractId = created.GetProperty("id").GetGuid();
        for (var index = 0; index < tenantIds.Length; index++)
        {
            var add = await client.PostAsJsonAsync($"/api/properties/{propertyId}/contracts/{contractId}/tenants/by-user", new
            {
                userId = tenantIds[index], joinDate = start, isContactPerson = index == 0,
                role = "ContractParty"
            });
            Assert.Equal(HttpStatusCode.Created, add.StatusCode);
        }
        Guid? signedDocumentId = null;
        var signedPdf = "%PDF-signed-contract"u8.ToArray();
        if (startOffsetDays == 0)
        {
            using var uploadBody = new MultipartFormDataContent();
            uploadBody.Add(new ByteArrayContent(signedPdf), "file", "signed.pdf");
            var upload = await client.PostAsync(
                $"/api/properties/{propertyId}/contracts/{contractId}/documents", uploadBody);
            Assert.Equal(HttpStatusCode.Created, upload.StatusCode);
            signedDocumentId = (await upload.Content.ReadFromJsonAsync<JsonElement>())
                .GetProperty("data").GetProperty("id").GetGuid();
        }
        var sent = await client.PostAsync($"/api/properties/{propertyId}/contracts/{contractId}/send-offer", null);
        Assert.Equal(HttpStatusCode.OK, sent.StatusCode);
        var offer = (await sent.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data");
        Assert.Equal("PendingTenantConfirmation", offer.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, offer.GetProperty("offerRulesVersionId").ValueKind);
        var version = offer.GetProperty("offerVersion").GetInt32();
        var hash = offer.GetProperty("offerTermsHash").GetString()!;
        var ownerDocuments = await client.GetFromJsonAsync<JsonElement>(
            $"/api/properties/{propertyId}/contracts/{contractId}/documents");
        Assert.Equal(signedDocumentId is null ? 0 : 1,
            ownerDocuments.GetProperty("data").GetArrayLength());
        if (existingRulesId is { } rulesId)
        {
            var rulesChanged = await client.PutAsJsonAsync($"/api/properties/{propertyId}/rules", new
            {
                content = "Nội quy mới", expectedVersionId = rulesId
            });
            Assert.Equal(HttpStatusCode.OK, rulesChanged.StatusCode);
        }

        if (testResend)
        {
            var path = $"/api/properties/{propertyId}/contracts/{contractId}";
            var updated = await client.PutAsJsonAsync(path, new
            {
                startDate = start, endDate = end, monthlyRent = 3100000, depositAmount = 0,
                tenancyMode = "CoTenancy"
            });
            Assert.Equal(HttpStatusCode.OK, updated.StatusCode);
            Assert.Equal("Draft", (await updated.Content.ReadFromJsonAsync<JsonElement>())
                .GetProperty("data").GetProperty("status").GetString());

            var resend = await client.PostAsync(path + "/send-offer", null);
            Assert.Equal(HttpStatusCode.OK, resend.StatusCode);
            var revised = (await resend.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data");
            var revisedVersion = revised.GetProperty("offerVersion").GetInt32();
            Assert.Equal(version + 1, revisedVersion);
            Assert.Equal(JsonValueKind.Null, revised.GetProperty("offerResponseDeadline").ValueKind);

            await SignInAsync(client, tenantAccounts[0].Phone, "Password123!");
            var rejectPath = $"/api/me/contracts/{contractId}/reject";
            var staleReject = await client.PostAsJsonAsync(rejectPath, new { offerVersion = version });
            Assert.Equal(HttpStatusCode.Conflict, staleReject.StatusCode);
            var rejection = await client.PostAsJsonAsync(rejectPath, new { offerVersion = revisedVersion, reason = "Cần trao đổi lại" });
            Assert.Equal(HttpStatusCode.OK, rejection.StatusCode);

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<RoomManagementDbContext>();
                var rejected = await db.Contracts.AsNoTracking().SingleAsync(x => x.Id == contractId);
                Assert.Equal(ContractStatus.Draft, rejected.Status);
                Assert.Equal("Cần trao đổi lại", rejected.TenantRejectionReason);
                Assert.Null(rejected.OfferResponseTimedOutAt);
            }

            await SignInAsync(client, "invitationOwner", "Pass123!");
            var unchanged = await client.PostAsync(path + "/send-offer", null);
            Assert.Equal(HttpStatusCode.Conflict, unchanged.StatusCode);
            var revisedAgain = await client.PutAsJsonAsync(path, new
            {
                startDate = start, endDate = end, monthlyRent = 3050000, depositAmount = 0,
                tenancyMode = "CoTenancy"
            });
            Assert.Equal(HttpStatusCode.OK, revisedAgain.StatusCode);
            var sentAgain = await client.PostAsync(path + "/send-offer", null);
            Assert.Equal(HttpStatusCode.OK, sentAgain.StatusCode);
            var current = (await sentAgain.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data");
            var nextVersion = current.GetProperty("offerVersion").GetInt32();
            var nextHash = current.GetProperty("offerTermsHash").GetString();
            Assert.Equal(revisedVersion + 1, nextVersion);
            Assert.Equal(JsonValueKind.Null, current.GetProperty("offerResponseDeadline").ValueKind);
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<RoomManagementDbContext>();
                var aged = DateTime.UtcNow.AddDays(-4);
                await db.Contracts.Where(x => x.Id == contractId).ExecuteUpdateAsync(setters => setters
                    .SetProperty(x => x.OfferSentAt, (DateTime?)aged));
                var types = await db.UserNotifications.Where(x => x.ContractId == contractId)
                    .Select(x => x.Type).Distinct().ToListAsync();
                foreach (var type in new[] { "ContractOfferResent", "ContractOfferRejected" })
                {
                    Assert.Contains(type, types);
                    Assert.Contains(type + "Operator", types);
                }
                Assert.DoesNotContain("ContractOfferTimedOut", types);
            }
            var agedOffer = (await client.GetFromJsonAsync<JsonElement>(path)).GetProperty("data");
            var beforeConfirm = await client.PostAsync(path + "/activate", null);
            Assert.Equal("PendingTenantConfirmation", agedOffer.GetProperty("status").GetString());
            Assert.Equal(HttpStatusCode.UnprocessableEntity, beforeConfirm.StatusCode);
            Assert.Equal("CONTRACT_AUTO_ACTIVATION", (await beforeConfirm.Content.ReadFromJsonAsync<JsonElement>())
                .GetProperty("code").GetString());
            output.WriteLine($"Resend v{nextVersion}, sent 4 days ago | status={agedOffer.GetProperty("status").GetString()} | approve={beforeConfirm.StatusCode}");

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<RoomManagementDbContext>();
                var migrator = db.GetService<IMigrator>();
                await migrator.MigrateAsync("20261123085733_AddRegistrationEmailChallenges");
                var historicalTime = DateTime.UtcNow.AddDays(-1);
                await db.Contracts.Where(x => x.Id == contractId).ExecuteUpdateAsync(setters => setters
                    .SetProperty(x => x.Status, ContractStatus.PendingOperatorConfirmation)
                    .SetProperty(x => x.OfferResponseDeadline, (DateTime?)historicalTime)
                    .SetProperty(x => x.OfferResponseTimedOutAt, (DateTime?)historicalTime));
                db.ContractOfferEvents.Add(new ContractOfferEvent
                {
                    Id = Guid.NewGuid(), ContractId = contractId, OfferVersion = nextVersion,
                    Action = "TenantResponseTimedOut", TermsHash = nextHash!, SnapshotJson = "{}",
                    ActorUserId = "system", CreatedAt = historicalTime
                });
                await db.SaveChangesAsync();
                await migrator.MigrateAsync();
                var migrated = await db.Contracts.AsNoTracking().SingleAsync(x => x.Id == contractId);
                var events = await db.ContractOfferEvents.CountAsync(x => x.ContractId == contractId && x.Action == "TenantResponseTimedOut");
                Assert.Equal(ContractStatus.PendingTenantConfirmation, migrated.Status);
                Assert.Null(migrated.OfferResponseDeadline);
                Assert.Null(migrated.OfferResponseTimedOutAt);
                Assert.Equal(1, events);
                output.WriteLine($"Legacy timed-out offer v{nextVersion} | migrated={migrated.Status} | retained timeout events={events}");
            }

            await SignInAsync(client, tenantAccounts[0].Phone, "Password123!");
            var confirmPath = $"/api/me/contracts/{contractId}/confirm";
            var staleConfirm = await client.PostAsJsonAsync(confirmPath, new { offerVersion = version, termsHash = hash });
            Assert.Equal(HttpStatusCode.Conflict, staleConfirm.StatusCode);
            var confirmedCurrent = await client.PostAsJsonAsync(confirmPath, new { offerVersion = nextVersion, termsHash = nextHash });
            Assert.Equal(HttpStatusCode.OK, confirmedCurrent.StatusCode);
            var activatedStatus = (await confirmedCurrent.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").GetProperty("status").GetString();
            Assert.Equal("PendingStart", activatedStatus);
            output.WriteLine($"Confirm v{version} | {staleConfirm.StatusCode}; confirm v{nextVersion} | {confirmedCurrent.StatusCode}, {activatedStatus}");
            return;
        }

        await SignInAsync(client, tenantAccounts[1].Phone, "Password123!");
        var tenantDocuments = await client.GetFromJsonAsync<JsonElement>($"/api/me/contracts/{contractId}/documents");
        Assert.Equal(signedDocumentId is null ? 0 : 1,
            tenantDocuments.GetProperty("data").GetArrayLength());
        if (signedDocumentId is { } documentId)
            Assert.Equal(signedPdf, await client.GetByteArrayAsync(
                $"/api/me/contracts/{contractId}/documents/{documentId}/content"));
        var memberJoin = await client.PostAsJsonAsync($"/api/me/contracts/{contractId}/join", new
        { offerVersion = version, termsHash = hash });
        Assert.Equal(HttpStatusCode.OK, memberJoin.StatusCode);
        var memberList = await client.GetFromJsonAsync<JsonElement>("/api/me/contracts");
        var afterMemberJoin = Assert.Single(memberList.GetProperty("data").EnumerateArray(),
            item => item.GetProperty("id").GetGuid() == contractId);
        Assert.Equal(startOffsetDays == 0 ? "Active" : "PendingStart",
            afterMemberJoin.GetProperty("status").GetString());

        await SignInAsync(client, tenantAccounts[0].Phone, "Password123!");
        var confirmed = await client.PostAsJsonAsync($"/api/me/contracts/{contractId}/confirm", new
        { offerVersion = version, termsHash = hash });
        Assert.Equal(HttpStatusCode.OK, confirmed.StatusCode);
        var confirmedData = (await confirmed.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data");
        Assert.Equal(startOffsetDays == 0 ? "Active" : "PendingStart",
            confirmedData.GetProperty("status").GetString());
        if (existingRulesId is not null)
        {
            var myRules = await client.GetFromJsonAsync<JsonElement>("/api/me/contract-rules");
            Assert.Empty(myRules.GetProperty("data").EnumerateArray());
        }

        await SignInAsync(client, "invitationOwner", "Pass123!");
        var detail = await client.GetFromJsonAsync<JsonElement>(
            $"/api/properties/{propertyId}/contracts/{contractId}");
        var detailData = detail.GetProperty("data");
        Assert.Equal(startOffsetDays == 0 ? 2 : 0,
            detailData.GetProperty("currentOccupantCount").GetInt32());
        Assert.Equal(startOffsetDays == 0 ? 2 : 0,
            detailData.GetProperty("memberCount").GetInt32());
        Assert.All(detailData.GetProperty("tenants").EnumerateArray(), tenant =>
            Assert.Equal(JsonValueKind.Null, tenant.GetProperty("currentRulesVersionId").ValueKind));
        var manualActivate = await client.PostAsync($"/api/properties/{propertyId}/contracts/{contractId}/activate", null);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, manualActivate.StatusCode);
        using (var scope = factory.Services.CreateScope())
        {
            var store = scope.ServiceProvider.GetRequiredService<IContractStore>();
            await store.ExpireDueAsync(start, CancellationToken.None);
            var db = scope.ServiceProvider.GetRequiredService<RoomManagementDbContext>();
            var contract = await db.Contracts.AsNoTracking().SingleAsync(x => x.Id == contractId);
            Assert.Equal(ContractStatus.Active, contract.Status);
            var links = await db.ContractTenants.Where(x => x.ContractId == contractId)
                .OrderBy(x => x.TenantId).ToListAsync();
            Assert.Equal(2, links.Count(x => x.InvitationAcceptedOfferVersion == version));
            Assert.Single(links, x => x.InvitationAcceptedOfferVersion == null);
            Assert.Empty(await db.ContractRulesAcceptances.Where(x => links.Select(link => link.Id).Contains(x.ContractTenantId)).ToListAsync());
        }

        if (startOffsetDays == 0)
        {
            var path = $"/api/properties/{propertyId}/contracts/{contractId}";
            var members = detailData.GetProperty("tenants").EnumerateArray().ToList();
            var representativeIndex = members.FindIndex(x => x.GetProperty("isContactPerson").GetBoolean());
            Assert.True(representativeIndex >= 0);
            var representativeId = members[representativeIndex].GetProperty("id").GetGuid();
            var unconfirmed = Assert.Single(members, x => !x.GetProperty("canRepresent").GetBoolean());
            var leavePath = $"{path}/tenants/{representativeId}/leave";
            using var invalid = await client.PostAsJsonAsync(leavePath, new
            {
                leaveDate = start, replacementLinkId = unconfirmed.GetProperty("id").GetGuid()
            });
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            await AssertRepresentativeAsync(representativeId);

            await SignInAsync(client, tenantAccounts[2].Phone, "Password123!");
            using var join = await client.PostAsJsonAsync($"/api/me/contracts/{contractId}/join", new
            { offerVersion = version, termsHash = hash });
            Assert.Equal(HttpStatusCode.OK, join.StatusCode);
            await SignInAsync(client, "invitationOwner", "Pass123!");

            var nextId = members[(representativeIndex + 1) % members.Count].GetProperty("id").GetGuid();
            var selectedId = members[(representativeIndex + 2) % members.Count].GetProperty("id").GetGuid();
            using var selected = await client.PostAsJsonAsync(leavePath, new { leaveDate = start, replacementLinkId = selectedId });
            Assert.Equal(HttpStatusCode.OK, selected.StatusCode);
            await AssertRepresentativeAsync(selectedId);

            using var automatic = await client.PostAsJsonAsync($"{path}/tenants/{selectedId}/leave", new { leaveDate = start });
            Assert.Equal(HttpStatusCode.OK, automatic.StatusCode);
            await AssertRepresentativeAsync(nextId);

            async Task AssertRepresentativeAsync(Guid expectedId)
            {
                var updated = await client.GetFromJsonAsync<JsonElement>(path);
                var tenants = updated.GetProperty("data").GetProperty("tenants").EnumerateArray();
                var representative = Assert.Single(tenants, x => x.GetProperty("isContactPerson").GetBoolean());
                Assert.Equal(expectedId, representative.GetProperty("id").GetGuid());
                Assert.Equal(JsonValueKind.Null, representative.GetProperty("leaveDate").ValueKind);
            }
        }
    }

    private static async Task SignInAsync(HttpClient client, string login, string password)
    {
        var response = await client.PostAsJsonAsync("/api/auth/login", new { userNameOrEmail = login, password });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var json = await response.Content.ReadFromJsonAsync<JsonElement>();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", json.GetProperty("accessToken").GetString());
    }

    private sealed class TestStorage : IObjectStorage
    {
        private readonly ConcurrentDictionary<string, byte[]> files = new();
        public async Task UploadAsync(string name, Stream content, string contentType, CancellationToken ct)
        {
            using var buffer = new MemoryStream();
            await content.CopyToAsync(buffer, ct);
            files[name] = buffer.ToArray();
        }
        public Task<Stream> OpenReadAsync(string name, CancellationToken ct) =>
            Task.FromResult<Stream>(new MemoryStream(files[name]));
        public Task DeleteAsync(string name, CancellationToken ct)
        { files.TryRemove(name, out _); return Task.CompletedTask; }
    }
}
