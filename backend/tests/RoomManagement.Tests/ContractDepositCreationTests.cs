using Microsoft.EntityFrameworkCore;
using RoomManagement.Business.DTOs;
using RoomManagement.Business.Errors;
using RoomManagement.Business.Interfaces;
using RoomManagement.Business.Services;
using RoomManagement.Data;
using RoomManagement.Domain;
using RoomManagement.Domain.Entities;
using RoomManagement.Domain.Enums;
using Xunit.Abstractions;

namespace RoomManagement.Tests;

public sealed class ContractDepositCreationTests(ITestOutputHelper output)
{
    [SqlServerFact]
    public async Task Sending_offer_reports_overlapping_contract_before_occupied_room_status()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var (ownerId, propertyId, roomId) = await SeedAsync(database);
        var start = VietnamDate.Today;
        var end = new DateOnly(start.Year, start.Month,
            DateTime.DaysInMonth(start.Year, start.Month));
        Guid draftId;
        await using (var db = database.CreateContext())
        {
            draftId = (await Service(db, ownerId).CreateAsync(propertyId,
                Input(roomId, "CT-NEW-DRAFT") with { StartDate = start, EndDate = end },
                CancellationToken.None)).Contract.Id;
            db.Contracts.Add(new Contract { Id = Guid.NewGuid(), RoomId = roomId,
                ContractCode = "CT-EXISTING", StartDate = start,
                EndDate = end, MonthlyRent = 3_000_000,
                Status = ContractStatus.Active, CreatedAt = DateTime.UtcNow });
            await db.Rooms.Where(r => r.Id == roomId)
                .ExecuteUpdateAsync(s => s.SetProperty(r => r.Status, RoomStatus.Occupied));
            await db.SaveChangesAsync();
        }
        await using (var db = database.CreateContext())
        {
            var room = await new RoomStore(db).GetResultAsync(propertyId, roomId, ownerId,
                CancellationToken.None);
            Assert.Equal(RoomStatus.Occupied, room!.Status);
            var draft = await db.Contracts.SingleAsync(c => c.Id == draftId);
            var error = await Assert.ThrowsAsync<BusinessException>(() =>
                new ContractStore(db).SendOfferSafelyAsync(draft, ownerId, CancellationToken.None));
            Assert.Equal("CONTRACT_PERIOD_OVERLAP", error.Code);
            Assert.Equal("CT-EXISTING", error.ConflictingContract?.Code);
        }
    }

    [SqlServerFact]
    public async Task Creation_saves_members_atomically_even_when_tenant_has_another_active_contract()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var (ownerId, propertyId, roomId) = await SeedAsync(database);
        var otherRoomId = Guid.NewGuid();
        var existingContractId = Guid.NewGuid();
        var profileId = Guid.NewGuid();
        const string tenantUserId = "multi-contract-tenant";
        const string occupantUserId = "atomic-create-occupant";
        await using (var db = database.CreateContext())
        {
            db.Users.Add(new AppUser { Id = tenantUserId, UserName = tenantUserId,
                NormalizedUserName = tenantUserId.ToUpperInvariant(), PasswordHash = "test-hash",
                Role = UserRoles.Tenant, IsActive = true, FullName = "Người thuê",
                PhoneNumber = "0912345678", CreatedAt = DateTime.UtcNow });
            db.Users.Add(new AppUser { Id = occupantUserId, UserName = occupantUserId,
                NormalizedUserName = occupantUserId.ToUpperInvariant(), PasswordHash = "test-hash",
                Role = UserRoles.Tenant, IsActive = true, FullName = "Người ở cùng", CreatedAt = DateTime.UtcNow });
            db.Rooms.Add(new Room { Id = otherRoomId, PropertyId = propertyId, RoomNumber = "B202",
                BasePrice = 3_000_000, MaxOccupants = 2, CreatedAt = DateTime.UtcNow });
            db.TenantProfiles.Add(new TenantProfile { Id = profileId, UserId = tenantUserId,
                FullName = "Người thuê", PhoneNumber = "0912345678",
                CreatedByUserId = tenantUserId, CreatedAt = DateTime.UtcNow });
            db.Contracts.Add(new Contract { Id = existingContractId, RoomId = otherRoomId,
                ContractCode = "CT-OTHER-ROOM", StartDate = new DateOnly(2027, 1, 1),
                EndDate = new DateOnly(2027, 1, 31), MonthlyRent = 3_000_000,
                Status = ContractStatus.Active, CreatedAt = DateTime.UtcNow });
            db.ContractTenants.Add(new ContractTenant { Id = Guid.NewGuid(),
                ContractId = existingContractId, TenantId = profileId,
                JoinDate = new DateOnly(2027, 1, 1), IsContactPerson = true,
                CreatedAt = DateTime.UtcNow });
            await db.SaveChangesAsync();
        }

        await using (var db = database.CreateContext())
        {
            var input = Input(roomId, "CT-SECOND-ROOM") with
            {
                TenancyMode = ContractTenancyMode.PrimaryTenantWithFamily,
                DepositPaymentStatus = InitialDepositPaymentStatus.Paid,
                DepositPaymentMethod = PaymentMethod.Cash,
                Members = [new(tenantUserId, true), new(occupantUserId, false, ContractTenantRole.AuthorizedOccupant)]
            };
            var created = await Service(db, ownerId).CreateAsync(propertyId, input, default);
            var members = await db.ContractTenants.Where(t => t.ContractId == created.Contract.Id).ToListAsync();
            Assert.Equal(2, members.Count);
            Assert.Single(members, member => member.IsContactPerson && member.Role == ContractTenantRole.ContractParty);
            Assert.Single(members, member => !member.IsContactPerson && member.Role == ContractTenantRole.AuthorizedOccupant);
            var deposit = await db.Invoices.SingleAsync(x => x.Id == created.DepositInvoiceId);
            var payment = await db.Payments.SingleAsync(x => x.InvoiceId == deposit.Id);
            Assert.Equal(InvoiceStatus.Issued, deposit.Status);
            Assert.Equal(input.DepositAmount, payment.VerifiedAmount);
            output.WriteLine($"Create with 2 members and paid deposit {input.DepositAmount:F0} | {created.Contract.Status}, members={members.Count}, invoice={deposit.Status}, payment={payment.Status}");
            var invalid = input with { ContractCode = "CT-NO-USER",
                StartDate = new DateOnly(2027, 2, 1), EndDate = new DateOnly(2027, 2, 28),
                Members = [new(tenantUserId, true), new("missing-user", false, ContractTenantRole.AuthorizedOccupant)] };
            var error = await Assert.ThrowsAsync<BusinessException>(() =>
                Service(db, ownerId).CreateAsync(propertyId, invalid, CancellationToken.None));
            Assert.Equal("TENANT_NOT_FOUND", error.Code);
            output.WriteLine($"Create with valid representative and missing occupant | {error.Code}");
        }
        await using (var db = database.CreateContext())
        {
            Assert.False(await db.Contracts.AnyAsync(c => c.ContractCode == "CT-NO-USER"));
            Assert.Single(await db.Invoices.ToListAsync());
            Assert.Single(await db.Payments.ToListAsync());
            Assert.Equal(3, await db.ContractTenants.CountAsync());
            output.WriteLine("Invalid request | added contracts=0, members=0, invoices=0, payments=0");
        }
    }

    [SqlServerFact]
    public async Task Draft_and_non_cancelled_contracts_reserve_room_while_cancelled_does_not()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var (ownerId, propertyId, roomId) = await SeedAsync(database);
        Guid firstId;
        await using (var db = database.CreateContext())
        {
            var service = Service(db, ownerId);
            firstId = (await service.CreateAsync(propertyId, Input(roomId, "CT-FIRST"), CancellationToken.None)).Contract.Id;

            // Creating another contract overlapping an existing Draft must be blocked.
            var draftOverlap = await Assert.ThrowsAsync<BusinessException>(() =>
                service.CreateAsync(propertyId, Input(roomId, "CT-SECOND") with
                {
                    StartDate = new DateOnly(2027, 1, 15),
                    EndDate = new DateOnly(2027, 2, 28)
                }, CancellationToken.None));
            Assert.Equal("CONTRACT_PERIOD_OVERLAP", draftOverlap.Code);
            Assert.Equal("CT-FIRST", draftOverlap.ConflictingContract?.Code);
        }
        await using (var db = database.CreateContext())
        {
            var candidate = new Contract { Id = Guid.NewGuid(), RoomId = roomId,
                StartDate = new DateOnly(2027, 1, 15), EndDate = new DateOnly(2027, 2, 28) };
            var store = new ContractStore(db);
            // Draft reserves the room for its period.
            Assert.True(await store.HasOverlappingContractAsync(candidate, CancellationToken.None));
            await db.Contracts.Where(c => c.Id == firstId)
                .ExecuteUpdateAsync(s => s.SetProperty(c => c.Status, ContractStatus.PendingTenantConfirmation));
            Assert.True(await store.HasOverlappingContractAsync(candidate, CancellationToken.None));
            // Strictly after the existing period does not overlap.
            candidate.StartDate = new DateOnly(2027, 2, 1);
            Assert.False(await store.HasOverlappingContractAsync(candidate, CancellationToken.None));
            // Cancelled contract does not reserve the room and allows recreating on the exact same period.
            candidate.StartDate = new DateOnly(2027, 1, 15);
            await db.Contracts.Where(c => c.Id == firstId)
                .ExecuteUpdateAsync(s => s.SetProperty(c => c.Status, ContractStatus.Cancelled));
            Assert.False(await store.HasOverlappingContractAsync(candidate, CancellationToken.None));
            var recreated = await Service(db, ownerId).CreateAsync(propertyId, Input(roomId, "CT-AFTER-CANCEL"), CancellationToken.None);
            Assert.Equal("CT-AFTER-CANCEL", recreated.Contract.ContractCode);
        }
    }

    [SqlServerFact]
    public async Task Inactive_drafts_cancel_after_five_days_except_paid_deposits()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var (ownerId, propertyId, roomId) = await SeedAsync(database);
        var now = DateTime.UtcNow;
        Guid unpaidId, paidId, recentlyUpdatedId;
        await using (var db = database.CreateContext())
        {
            var service = Service(db, ownerId);
            unpaidId = (await service.CreateAsync(propertyId, Input(roomId, "CT-OLD-UNPAID"), CancellationToken.None)).Contract.Id;
            paidId = (await service.CreateAsync(propertyId, Input(roomId, "CT-OLD-PAID") with
            {
                StartDate = new DateOnly(2027, 2, 1),
                EndDate = new DateOnly(2027, 2, 28),
                DepositPaymentStatus = InitialDepositPaymentStatus.Paid,
                DepositPaymentMethod = PaymentMethod.Cash,
                DepositPaidAt = new DateTimeOffset(now.AddDays(-6), TimeSpan.Zero)
            }, CancellationToken.None)).Contract.Id;
            recentlyUpdatedId = (await service.CreateAsync(propertyId, Input(roomId, "CT-RECENT") with
            {
                StartDate = new DateOnly(2027, 3, 1),
                EndDate = new DateOnly(2027, 3, 31)
            }, CancellationToken.None)).Contract.Id;
        }
        await using (var db = database.CreateContext())
        {
            await db.Contracts.Where(c => c.Id == unpaidId || c.Id == paidId || c.Id == recentlyUpdatedId)
                .ExecuteUpdateAsync(s => s.SetProperty(c => c.CreatedAt, now.AddDays(-6)));
            await db.Contracts.Where(c => c.Id == recentlyUpdatedId)
                .ExecuteUpdateAsync(s => s.SetProperty(c => c.UpdatedAt, now.AddDays(-1)));
            var result = await new ContractDraftExpiryService(db).CancelInactiveAsync(now, CancellationToken.None);
            Assert.Equal(1, result.Cancelled);
            Assert.Equal(1, result.NeedsReview);
            Assert.Equal(ContractStatus.Cancelled, (await db.Contracts.SingleAsync(c => c.Id == unpaidId)).Status);
            Assert.Equal(InvoiceStatus.Cancelled, (await db.Invoices.SingleAsync(i => i.ContractId == unpaidId)).Status);
            Assert.Equal(ContractStatus.Draft, (await db.Contracts.SingleAsync(c => c.Id == paidId)).Status);
            Assert.Equal(ContractStatus.Draft, (await db.Contracts.SingleAsync(c => c.Id == recentlyUpdatedId)).Status);
            Assert.Single(await db.UserNotifications.Where(n => n.ContractId == paidId &&
                n.Type == "ContractDraftNeedsReview").ToListAsync());
        }
    }

    [SqlServerFact]
    public async Task Creating_contract_creates_issued_deposit_and_optional_verified_payment()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var (ownerId, propertyId, roomId) = await SeedAsync(database);
        var paidAt = DateTimeOffset.UtcNow.AddMinutes(-10);
        Guid unpaidId;
        Guid paidId;
        Guid zeroId;
        await using (var context = database.CreateContext())
        {
            var service = Service(context, ownerId);
            var unpaid = await service.CreateAsync(propertyId, Input(roomId, "CT-UNPAID"), CancellationToken.None);
            var paid = await service.CreateAsync(propertyId, Input(roomId, "CT-PAID") with
            {
                StartDate = new DateOnly(2027, 2, 1),
                EndDate = new DateOnly(2027, 2, 28),
                DepositPaymentStatus = InitialDepositPaymentStatus.Paid,
                DepositPaymentMethod = PaymentMethod.BankTransfer,
                DepositPaidAt = paidAt
            }, CancellationToken.None);
            var zero = await service.CreateAsync(propertyId, Input(roomId, "CT-ZERO") with
            {
                StartDate = new DateOnly(2027, 3, 1),
                EndDate = new DateOnly(2027, 3, 31),
                DepositAmount = 0
            }, CancellationToken.None);
            unpaidId = unpaid.Contract.Id;
            paidId = paid.Contract.Id;
            zeroId = zero.Contract.Id;
            Assert.NotNull(unpaid.DepositInvoiceId);
            Assert.NotNull(paid.DepositInvoiceId);
            Assert.Null(zero.DepositInvoiceId);
        }

        await using (var context = database.CreateContext())
        {
            var unpaid = await context.Invoices.SingleAsync(x => x.ContractId == unpaidId);
            var paid = await context.Invoices.SingleAsync(x => x.ContractId == paidId);
            Assert.Equal(InvoiceStatus.Issued, unpaid.Status);
            Assert.Equal(InvoiceType.Deposit, unpaid.InvoiceType);
            Assert.Equal(1_000_000m, unpaid.TotalAmount);
            Assert.Equal(unpaid.TotalAmount, (await context.InvoiceItems.SingleAsync(x => x.InvoiceId == unpaid.Id)).Amount);
            Assert.Equal(1_000_000m, (await context.InvoiceBalances.SingleAsync(x => x.InvoiceId == unpaid.Id)).RemainingAmount);
            Assert.Empty(await context.Payments.Where(x => x.InvoiceId == unpaid.Id).ToListAsync());

            var payment = await context.Payments.SingleAsync(x => x.InvoiceId == paid.Id);
            Assert.Equal(PaymentStatus.Success, payment.Status);
            Assert.Equal(PaymentMethod.BankTransfer, payment.PaymentMethod);
            Assert.Equal(1_000_000m, payment.VerifiedAmount);
            Assert.Equal(ownerId, payment.VerifiedByUserId);
            Assert.True(Math.Abs((payment.PaidAt!.Value - paidAt.UtcDateTime).TotalSeconds) < 1);
            Assert.Single(await context.PaymentReviewEvents.Where(x => x.PaymentId == payment.Id).ToListAsync());
            Assert.Equal(0m, (await context.InvoiceBalances.SingleAsync(x => x.InvoiceId == paid.Id)).RemainingAmount);
            Assert.Empty(await context.Invoices.Where(x => x.ContractId == zeroId).ToListAsync());
        }
    }

    [SqlServerFact]
    public async Task Invalid_paid_choice_and_duplicate_code_leave_no_extra_financial_rows()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var (ownerId, propertyId, roomId) = await SeedAsync(database);
        await using (var context = database.CreateContext())
        {
            var service = Service(context, ownerId);
            var invalid = Input(roomId, "CT-INVALID") with
            {
                DepositPaymentStatus = InitialDepositPaymentStatus.Paid
            };
            var error = await Assert.ThrowsAsync<BusinessException>(() =>
                service.CreateAsync(propertyId, invalid, CancellationToken.None));
            Assert.Equal("DEPOSIT_PAYMENT_INVALID", error.Code);
            await service.CreateAsync(propertyId, Input(roomId, "CT-UNIQUE"), CancellationToken.None);
        }
        await using (var context = database.CreateContext())
        {
            var service = Service(context, ownerId);
            await Assert.ThrowsAsync<BusinessException>(() =>
                service.CreateAsync(propertyId, Input(roomId, "CT-UNIQUE") with
                {
                    DepositPaymentStatus = InitialDepositPaymentStatus.Paid,
                    DepositPaymentMethod = PaymentMethod.Cash,
                    DepositPaidAt = DateTimeOffset.UtcNow.AddMinutes(-5)
                }, CancellationToken.None));
        }
        await using (var context = database.CreateContext())
        {
            Assert.Single(await context.Contracts.ToListAsync());
            Assert.Single(await context.Invoices.ToListAsync());
            Assert.Single(await context.InvoiceItems.ToListAsync());
            Assert.Empty(await context.Payments.ToListAsync());
        }
    }

    [SqlServerFact]
    public async Task Creation_blocks_overlapping_period_with_existing_active_or_closed_contract()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var (ownerId, propertyId, roomId) = await SeedAsync(database);
        var today = VietnamDate.Today;
        var currentMonthStart = new DateOnly(today.Year, today.Month, 1);
        var existingStart = currentMonthStart.AddMonths(-1);
        var existingEnd = currentMonthStart.AddMonths(2).AddDays(-1);
        var overlapStart = today;
        var overlapEnd = currentMonthStart.AddMonths(3).AddDays(-1);

        await using (var db = database.CreateContext())
        {
            db.Contracts.Add(new Contract
            {
                Id = Guid.NewGuid(),
                RoomId = roomId,
                ContractCode = "CT-SEP-NOV-ACTIVE",
                StartDate = existingStart,
                EndDate = existingEnd,
                MonthlyRent = 3_000_000m,
                Status = ContractStatus.Active,
                CreatedAt = DateTime.UtcNow
            });
            await db.SaveChangesAsync();
        }

        await using (var db = database.CreateContext())
        {
            var error = await Assert.ThrowsAsync<BusinessException>(() =>
                Service(db, ownerId).CreateAsync(propertyId,
                    Input(roomId, "CT-OVERLAP-ACTIVE") with { StartDate = overlapStart, EndDate = overlapEnd },
                    CancellationToken.None));
            Assert.Equal("CONTRACT_PERIOD_OVERLAP", error.Code);
            Assert.Equal("CT-SEP-NOV-ACTIVE", error.ConflictingContract?.Code);
        }

        // Even if the previous contract is already Expired, overlapping its period must be blocked.
        await using (var db = database.CreateContext())
        {
            await db.Contracts.Where(c => c.ContractCode == "CT-SEP-NOV-ACTIVE")
                .ExecuteUpdateAsync(s => s
                    .SetProperty(c => c.Status, ContractStatus.Expired));
        }

        await using (var db = database.CreateContext())
        {
            var error = await Assert.ThrowsAsync<BusinessException>(() =>
                Service(db, ownerId).CreateAsync(propertyId,
                    Input(roomId, "CT-OVERLAP-EXPIRED") with { StartDate = overlapStart, EndDate = overlapEnd },
                    CancellationToken.None));
            Assert.Equal("CONTRACT_PERIOD_OVERLAP", error.Code);
            Assert.Equal("CT-SEP-NOV-ACTIVE", error.ConflictingContract?.Code);
        }

        // Even if the previous contract is Terminated with HandoverOn == today, starting on today must be blocked.
        var handoverDate = today;
        await using (var db = database.CreateContext())
        {
            await db.Contracts.Where(c => c.ContractCode == "CT-SEP-NOV-ACTIVE")
                .ExecuteUpdateAsync(s => s
                    .SetProperty(c => c.Status, ContractStatus.Terminated)
                    .SetProperty(c => c.HandoverOn, handoverDate));
        }

        await using (var db = database.CreateContext())
        {
            var error = await Assert.ThrowsAsync<BusinessException>(() =>
                Service(db, ownerId).CreateAsync(propertyId,
                    Input(roomId, "CT-OVERLAP-TERMINATED") with { StartDate = overlapStart, EndDate = overlapEnd },
                    CancellationToken.None));
            Assert.Equal("CONTRACT_PERIOD_OVERLAP", error.Code);
            Assert.Equal("CT-SEP-NOV-ACTIVE", error.ConflictingContract?.Code);
            Assert.Equal(handoverDate, error.ConflictingContract?.EndDate);
        }

        // Starting strictly after HandoverOn of the terminated contract is allowed.
        var validStart = handoverDate.AddDays(1);
        await using (var db = database.CreateContext())
        {
            var created = await Service(db, ownerId).CreateAsync(propertyId,
                Input(roomId, "CT-AFTER-HANDOVER") with { StartDate = validStart, EndDate = overlapEnd },
                CancellationToken.None);
            Assert.Equal("CT-AFTER-HANDOVER", created.Contract.ContractCode);

            // Editing that Draft contract's startDate back into the terminated contract's period must also be blocked.
            var updateError = await Assert.ThrowsAsync<BusinessException>(() =>
                Service(db, ownerId).UpdateOfferTermsAsync(propertyId, created.Contract.Id,
                    new UpdateContractOfferInput(overlapStart, overlapEnd, 3_000_000m, 1_000_000m, 5, null, ContractTenancyMode.CoTenancy),
                    CancellationToken.None));
            Assert.Equal("CONTRACT_PERIOD_OVERLAP", updateError.Code);
            Assert.Equal("CT-SEP-NOV-ACTIVE", updateError.ConflictingContract?.Code);
        }
    }

    [SqlServerFact]
    public async Task Creation_and_update_block_start_date_before_today_and_default_payment_due_day()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var (ownerId, propertyId, roomId) = await SeedAsync(database);
        var today = VietnamDate.Today;
        var yesterday = today.AddDays(-1);
        var currentMonthStart = new DateOnly(today.Year, today.Month, 1);
        var end = currentMonthStart.AddMonths(2).AddDays(-1);

        await using (var db = database.CreateContext())
        {
            var error = await Assert.ThrowsAsync<BusinessException>(() =>
                Service(db, ownerId).CreateAsync(propertyId,
                    Input(roomId, "CT-PAST-START") with { StartDate = yesterday, EndDate = end, PaymentDueDay = null },
                    CancellationToken.None));
            Assert.Equal("CONTRACT_START_DATE_INVALID", error.Code);

            // Starting today with PaymentDueDay omitted succeeds and defaults PaymentDueDay to 5.
            var created = await Service(db, ownerId).CreateAsync(propertyId,
                Input(roomId, "CT-TODAY-START") with { StartDate = today, EndDate = end, PaymentDueDay = null },
                CancellationToken.None);
            Assert.Equal((byte)5, created.Contract.PaymentDueDay);

            // Updating a draft contract's StartDate to before today is also blocked.
            var updateError = await Assert.ThrowsAsync<BusinessException>(() =>
                Service(db, ownerId).UpdateOfferTermsAsync(propertyId, created.Contract.Id,
                    new UpdateContractOfferInput(yesterday, end, 3_000_000m, 1_000_000m, 5, null, ContractTenancyMode.CoTenancy),
                    CancellationToken.None));
            Assert.Equal("CONTRACT_START_DATE_INVALID", updateError.Code);
        }
    }

    [SqlServerFact]
    public async Task Pending_settlement_and_pending_cancel_settlement_allow_new_contract_appropriately()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var (ownerId, propertyId, roomId) = await SeedAsync(database);
        var today = VietnamDate.Today;
        var currentMonthStart = new DateOnly(today.Year, today.Month, 1);
        var existingStart = currentMonthStart.AddMonths(-1);
        var existingEnd = currentMonthStart.AddMonths(2).AddDays(-1);
        var newEnd = currentMonthStart.AddMonths(3).AddDays(-1);
        var handoverDate = today.AddDays(1);

        // 1. PendingCancelSettlement must not block creating a new contract in the same period.
        await using (var db = database.CreateContext())
        {
            db.Contracts.Add(new Contract
            {
                Id = Guid.NewGuid(),
                RoomId = roomId,
                ContractCode = "CT-PENDING-CANCEL",
                StartDate = today,
                EndDate = existingEnd,
                MonthlyRent = 3_000_000m,
                Status = ContractStatus.PendingCancelSettlement,
                CreatedAt = DateTime.UtcNow
            });
            await db.SaveChangesAsync();
        }

        await using (var db = database.CreateContext())
        {
            var created = await Service(db, ownerId).CreateAsync(propertyId,
                Input(roomId, "CT-AFTER-CANCEL-SETTLEMENT") with { StartDate = today, EndDate = newEnd },
                CancellationToken.None);
            Assert.Equal("CT-AFTER-CANCEL-SETTLEMENT", created.Contract.ContractCode);

            // Cancel it so the room is free for the PendingSettlement check below.
            await db.Contracts.Where(c => c.Id == created.Contract.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(c => c.Status, ContractStatus.Cancelled));
        }

        // 2. PendingSettlement with HandoverOn: blocks StartDate < HandoverOn, allows StartDate == HandoverOn.
        await using (var db = database.CreateContext())
        {
            db.Contracts.Add(new Contract
            {
                Id = Guid.NewGuid(),
                RoomId = roomId,
                ContractCode = "CT-PENDING-SETTLEMENT",
                StartDate = existingStart,
                EndDate = existingEnd,
                HandoverOn = handoverDate,
                MonthlyRent = 3_000_000m,
                Status = ContractStatus.PendingSettlement,
                CreatedAt = DateTime.UtcNow
            });
            await db.SaveChangesAsync();
        }

        await using (var db = database.CreateContext())
        {
            var overlapError = await Assert.ThrowsAsync<BusinessException>(() =>
                Service(db, ownerId).CreateAsync(propertyId,
                    Input(roomId, "CT-BEFORE-HANDOVER") with { StartDate = today, EndDate = newEnd },
                    CancellationToken.None));
            Assert.Equal("CONTRACT_PERIOD_OVERLAP", overlapError.Code);
            Assert.Equal("CT-PENDING-SETTLEMENT", overlapError.ConflictingContract?.Code);

            var sameDay = await Service(db, ownerId).CreateAsync(propertyId,
                Input(roomId, "CT-ON-HANDOVER") with { StartDate = handoverDate, EndDate = newEnd },
                CancellationToken.None);
            Assert.Equal("CT-ON-HANDOVER", sameDay.Contract.ContractCode);
        }
    }

    private static ContractService Service(RoomManagementDbContext context, string ownerId) =>
        new(new CurrentLandlord(ownerId), new LandlordStore(context), new ContractStore(context));

    private static CreateContractInput Input(Guid roomId, string code) =>
        new(roomId, code, new DateOnly(2027, 1, 1), new DateOnly(2027, 1, 31),
            3_000_000m, 1_000_000m, 5, null);

    private static async Task<(string OwnerId, Guid PropertyId, Guid RoomId)> SeedAsync(SqlServerDatabase database)
    {
        const string ownerId = "deposit-creation-owner";
        var propertyId = Guid.NewGuid();
        var roomId = Guid.NewGuid();
        await using var context = database.CreateContext();
        context.Users.Add(new AppUser
        {
            Id = ownerId, UserName = ownerId, NormalizedUserName = ownerId.ToUpperInvariant(),
            PasswordHash = "test-hash", Role = UserRoles.Landlord,
            IsActive = true, CreatedAt = DateTime.UtcNow
        });
        context.Properties.Add(new Property
        {
            Id = propertyId, OwnerUserId = ownerId, Name = "Khu kiểm thử cọc",
            Address = "Địa chỉ thử", IsActive = true, CreatedAt = DateTime.UtcNow
        });
        context.Rooms.Add(new Room
        {
            Id = roomId, PropertyId = propertyId, RoomNumber = "A101",
            BasePrice = 3_000_000m, MaxOccupants = 2, CreatedAt = DateTime.UtcNow
        });
        await context.SaveChangesAsync();
        return (ownerId, propertyId, roomId);
    }

    private sealed record CurrentLandlord(string UserId) : ICurrentLandlord
    {
        public string GetUserId() => UserId;
    }
}
