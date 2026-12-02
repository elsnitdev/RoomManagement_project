using Microsoft.EntityFrameworkCore;
using RoomManagement.Business.Errors;
using RoomManagement.Business.Services;
using RoomManagement.Data;
using RoomManagement.Domain;
using RoomManagement.Domain.Entities;
using RoomManagement.Domain.Enums;

namespace RoomManagement.Tests;

public sealed class EarlyExitStoreTests
{
    [SqlServerFact]
    public async Task Settlement_records_refund_and_retained_deposit_and_closes_balance()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var today = VietnamDate.Today;
        var ownerId = "settlement-deposit-owner";
        await using var db = database.CreateContext();
        db.Users.Add(new AppUser { Id = ownerId, UserName = ownerId, NormalizedUserName = ownerId.ToUpperInvariant(),
            PasswordHash = "test", Role = UserRoles.Landlord, IsActive = true, CreatedAt = DateTime.UtcNow });
        var propertyId = Guid.NewGuid();
        db.Properties.Add(new Property { Id = propertyId, OwnerUserId = ownerId, Name = "Khu thử",
            Address = "Địa chỉ", IsActive = true, CreatedAt = DateTime.UtcNow });
        foreach (var (mode, refund) in new[] { ("Refunded", 100m), ("PartialRefund", 40m), ("Forfeited", 0m) })
        {
            var roomId = Guid.NewGuid();
            var contractId = Guid.NewGuid();
            var depositId = Guid.NewGuid();
            db.Rooms.Add(new Room { Id = roomId, PropertyId = propertyId, RoomNumber = mode,
                BasePrice = 100, MaxOccupants = 1, CreatedAt = DateTime.UtcNow });
            var contract = new Contract { Id = contractId, RoomId = roomId, ContractCode = $"CT-{contractId:N}",
                StartDate = new DateOnly(today.Year, today.Month, 1), HandoverOn = today, MonthlyRent = 0,
                DepositAmount = 100, PaymentDueDay = 5, Status = ContractStatus.PendingSettlement, CreatedAt = DateTime.UtcNow };
            db.Contracts.Add(contract);
            db.Invoices.AddRange(
                new Invoice { Id = depositId, ContractId = contractId, RoomId = roomId, InvoiceCode = $"DEP-{depositId:N}",
                    InvoiceType = InvoiceType.Deposit, IssueDate = today, DueDate = today, TotalAmount = 100,
                    Status = InvoiceStatus.Issued, CreatedAt = DateTime.UtcNow },
                new Invoice { Id = Guid.NewGuid(), ContractId = contractId, RoomId = roomId, InvoiceCode = $"INV-{contractId:N}",
                    InvoiceType = InvoiceType.Monthly, BillingYear = (short)today.Year, BillingMonth = (byte)today.Month,
                    IssueDate = today, DueDate = today, TotalAmount = 0, Status = InvoiceStatus.Issued, CreatedAt = DateTime.UtcNow });
            db.Payments.Add(new Payment { Id = Guid.NewGuid(), InvoiceId = depositId, ClaimedAmount = 100,
                VerifiedAmount = 100, PaymentMethod = PaymentMethod.Cash, Status = PaymentStatus.Success,
                PaidAt = DateTime.UtcNow, VerifiedAt = DateTime.UtcNow, VerifiedByUserId = ownerId,
                IdempotencyKey = Guid.NewGuid().ToString("N"), CreatedAt = DateTime.UtcNow });
            await db.SaveChangesAsync();
            var store = new ContractStore(db);
            if (mode != "Refunded")
                await Assert.ThrowsAsync<BusinessException>(() => store.CompleteSettlementAsync(contract, mode, refund, null, CancellationToken.None));
            await store.CompleteSettlementAsync(contract, mode, refund, "Theo thỏa thuận", CancellationToken.None);
            var settlement = await db.ContractSettlements.SingleAsync(x => x.ContractId == contractId);
            Assert.Equal(refund, settlement.RefundAmount);
            Assert.Equal(100 - refund, settlement.ForfeitedAmount);
            Assert.Equal(0, (await db.ContractDepositBalances.SingleAsync(x => x.ContractId == contractId)).DepositHeld);
            Assert.Equal(ContractStatus.Terminated, contract.Status);
        }
    }

    [SqlServerFact]
    public async Task Handover_releases_room_but_keeps_contract_pending_until_financials_close()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var today = VietnamDate.Today;
        var start = new DateOnly(today.Year, today.Month, 1);
        var ownerId = "early-exit-owner";
        var propertyId = Guid.NewGuid();
        var roomId = Guid.NewGuid();
        var contractId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();
        await using (var db = database.CreateContext())
        {
            db.Users.Add(new AppUser { Id = ownerId, UserName = ownerId,
                NormalizedUserName = ownerId.ToUpperInvariant(), PasswordHash = "test-hash",
                Role = UserRoles.Landlord, IsActive = true, CreatedAt = DateTime.UtcNow });
            db.Properties.Add(new Property { Id = propertyId, OwnerUserId = ownerId,
                Name = "Khu thử", Address = "Địa chỉ", IsActive = true, CreatedAt = DateTime.UtcNow });
            db.Rooms.Add(new Room { Id = roomId, PropertyId = propertyId,
                RoomNumber = "A101", BasePrice = 3_000_000, MaxOccupants = 2,
                CreatedAt = DateTime.UtcNow });
            db.TenantProfiles.Add(new TenantProfile { Id = tenantId, FullName = "Người thuê",
                CreatedByUserId = ownerId, CreatedAt = DateTime.UtcNow });
            db.Contracts.Add(new Contract { Id = contractId, RoomId = roomId,
                ContractCode = $"CT-{contractId:N}", StartDate = start,
                MonthlyRent = 3_000_000, DepositAmount = 0, PaymentDueDay = 5,
                Status = ContractStatus.Active, CreatedAt = DateTime.UtcNow });
            db.ContractTenants.Add(new ContractTenant { Id = Guid.NewGuid(),
                ContractId = contractId, TenantId = tenantId, JoinDate = start,
                IsContactPerson = true, CreatedAt = DateTime.UtcNow });
            await db.SaveChangesAsync();
        }

        await using (var db = database.CreateContext())
        {
            var store = new ContractStore(db);
            var contract = await db.Contracts.SingleAsync(x => x.Id == contractId);
            await store.StartEarlyExitAsync(contract, "Rời trước hạn", CancellationToken.None);
            Assert.Equal(ContractStatus.PendingMoveOut, contract.Status);
            Assert.True(await new RoomStore(db).HasActiveContractAsync(roomId, CancellationToken.None));
            await store.RecordContractReadingAsync(contract, UtilityType.Electricity,
                (short)today.Year, (byte)today.Month, 100, 110, CancellationToken.None);
            await store.RecordContractReadingAsync(contract, UtilityType.Water,
                (short)today.Year, (byte)today.Month, 20, 22, CancellationToken.None);
            await store.HandoverAsync(contract, today, CancellationToken.None);
            Assert.Equal(ContractStatus.PendingSettlement, contract.Status);
            Assert.Equal(today, contract.HandoverOn);
            Assert.True(await new RoomStore(db).HasActiveContractAsync(roomId, CancellationToken.None));
            var tenant = await db.ContractTenants.SingleAsync(x => x.ContractId == contractId);
            Assert.Equal(today, tenant.LeaveDate);
            var nextContract = new Contract { Id = Guid.NewGuid(), RoomId = roomId,
                ContractCode = $"CT-{Guid.NewGuid():N}", StartDate = today,
                MonthlyRent = 3_000_000, DepositAmount = 0, Status = ContractStatus.Draft };
            Assert.True(await store.HasOverlappingContractAsync(nextContract, CancellationToken.None));
            nextContract.CreatedAt = DateTime.UtcNow;
            db.Contracts.Add(nextContract);
            await db.SaveChangesAsync();
            var overlap = await Assert.ThrowsAsync<BusinessException>(() =>
                store.ActivateSafelyAsync(nextContract, CancellationToken.None));
            Assert.Equal("CONTRACT_ROOM_CONFLICT", overlap.Code);
            nextContract.StartDate = today.AddDays(1);
            await db.SaveChangesAsync();
            Assert.False(await store.HasOverlappingContractAsync(nextContract, CancellationToken.None));
            var error = await Assert.ThrowsAsync<BusinessException>(() =>
                store.CompleteSettlementAsync(contract, "NoDeposit", 0, null, CancellationToken.None));
            Assert.Equal("CONTRACT_MONTHLY_INVOICE_MISSING", error.Code);

            nextContract.Status = ContractStatus.Active;
            await db.SaveChangesAsync();
            var invoices = new InvoiceStore(db);
            var finalInvoiceId = Guid.Empty;
            var nextInvoiceId = Guid.Empty;
            foreach (var currentContract in new[] { contract, nextContract })
            {
                var invoiceId = Guid.NewGuid();
                if (currentContract.Id == contractId) finalInvoiceId = invoiceId;
                else nextInvoiceId = invoiceId;
                var invoice = new Invoice { Id = invoiceId, ContractId = currentContract.Id,
                    RoomId = roomId, InvoiceCode = $"INV-{invoiceId:N}",
                    InvoiceType = InvoiceType.Monthly, BillingYear = (short)today.Year,
                    BillingMonth = (byte)today.Month, IssueDate = today,
                    DueDate = today.AddDays(5), TotalAmount = 100,
                    Status = InvoiceStatus.Draft, CreatedAt = DateTime.UtcNow };
                var item = new InvoiceItem { Id = Guid.NewGuid(), InvoiceId = invoiceId,
                    ItemType = InvoiceItemType.Rent, Description = "Tiền phòng", Quantity = 1,
                    UnitPrice = 100, Amount = 100, CreatedAt = DateTime.UtcNow };
                await invoices.CreateDraftAsync(invoice, [item], ownerId, CancellationToken.None);
            }
            Assert.Equal(2, await db.Invoices.CountAsync(x => x.RoomId == roomId &&
                x.InvoiceType == InvoiceType.Monthly && x.BillingYear == today.Year &&
                x.BillingMonth == today.Month));
            await invoices.IssueAsync(finalInvoiceId, ownerId, CancellationToken.None);
            await invoices.IssueAsync(nextInvoiceId, ownerId, CancellationToken.None);
            var unpaid = await Assert.ThrowsAsync<BusinessException>(() =>
                store.CompleteSettlementAsync(contract, "NoDeposit", 0, null, CancellationToken.None));
            Assert.Equal("CONTRACT_FINANCIALS_OPEN", unpaid.Code);
            db.Payments.Add(new Payment { Id = Guid.NewGuid(), InvoiceId = finalInvoiceId,
                ClaimedAmount = 100, VerifiedAmount = 100, PaymentMethod = PaymentMethod.Cash,
                Status = PaymentStatus.Success, PaidAt = DateTime.UtcNow,
                VerifiedAt = DateTime.UtcNow, VerifiedByUserId = ownerId,
                IdempotencyKey = Guid.NewGuid().ToString("N"), CreatedAt = DateTime.UtcNow });
            await db.SaveChangesAsync();
            await store.CompleteSettlementAsync(contract, "NoDeposit", 0, null, CancellationToken.None);
            Assert.Equal(ContractStatus.Terminated, contract.Status);
            Assert.Equal(today, contract.ClosedOn);
            Assert.True(await db.ContractSettlements.AnyAsync(x => x.ContractId == contractId &&
                x.DepositDisposition == "NoDeposit"));
        }
    }

    [SqlServerFact]
    public async Task Complete_settlement_with_unpaid_debt_records_outstanding_and_allows_post_close_payment()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var today = VietnamDate.Today;
        var start = new DateOnly(today.Year, today.Month, 1);
        var ownerId = "unpaid-close-owner";
        var propertyId = Guid.NewGuid();
        var roomId = Guid.NewGuid();
        var contractId = Guid.NewGuid();
        var depositId = Guid.NewGuid();
        var monthlyId = Guid.NewGuid();
        var draftOneOffId = Guid.NewGuid();

        await using var db = database.CreateContext();
        db.Users.Add(new AppUser
        {
            Id = ownerId, UserName = ownerId, NormalizedUserName = ownerId.ToUpperInvariant(),
            PasswordHash = "test", Role = UserRoles.Landlord, IsActive = true, CreatedAt = DateTime.UtcNow
        });
        db.Properties.Add(new Property
        {
            Id = propertyId, OwnerUserId = ownerId, Name = "Khu thử",
            Address = "Địa chỉ", IsActive = true, CreatedAt = DateTime.UtcNow
        });
        db.Rooms.Add(new Room
        {
            Id = roomId, PropertyId = propertyId, RoomNumber = "P508",
            BasePrice = 3_000_000, MaxOccupants = 2, CreatedAt = DateTime.UtcNow
        });
        var contract = new Contract
        {
            Id = contractId, RoomId = roomId, ContractCode = "HD-UNPAID-01",
            StartDate = start, HandoverOn = today, MonthlyRent = 3_000_000, DepositAmount = 3_000_000,
            PaymentDueDay = 5, Status = ContractStatus.PendingSettlement, CreatedAt = DateTime.UtcNow
        };
        db.Contracts.Add(contract);
        db.Invoices.AddRange(
            new Invoice
            {
                Id = depositId, ContractId = contractId, RoomId = roomId, InvoiceCode = "DEP-508",
                InvoiceType = InvoiceType.Deposit, IssueDate = start, DueDate = start, TotalAmount = 3_000_000,
                Status = InvoiceStatus.Issued, CreatedAt = DateTime.UtcNow
            },
            new Invoice
            {
                Id = monthlyId, ContractId = contractId, RoomId = roomId, InvoiceCode = "INV-508",
                InvoiceType = InvoiceType.Monthly, BillingYear = (short)today.Year, BillingMonth = (byte)today.Month,
                IssueDate = today, DueDate = today, TotalAmount = 1_800_000, Status = InvoiceStatus.Issued,
                CreatedAt = DateTime.UtcNow
            },
            new Invoice
            {
                Id = draftOneOffId, ContractId = contractId, RoomId = roomId, InvoiceCode = "DRAFT-508",
                InvoiceType = InvoiceType.Damage, IssueDate = today, DueDate = today, TotalAmount = 200_000,
                Status = InvoiceStatus.Draft, CreatedAt = DateTime.UtcNow
            });
        db.Payments.Add(new Payment
        {
            Id = Guid.NewGuid(), InvoiceId = depositId, ClaimedAmount = 3_000_000,
            VerifiedAmount = 3_000_000, PaymentMethod = PaymentMethod.Cash, Status = PaymentStatus.Success,
            PaidAt = DateTime.UtcNow, VerifiedAt = DateTime.UtcNow, VerifiedByUserId = ownerId,
            IdempotencyKey = Guid.NewGuid().ToString("N"), CreatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var store = new ContractStore(db);

        // 1. Còn hóa đơn nháp: dù allowUnpaidClose = true vẫn phải chặn
        var draftBlocked = await Assert.ThrowsAsync<BusinessException>(() =>
            store.CompleteSettlementAsync(contract, "Forfeited", 0, "Có lý do", CancellationToken.None, ownerId, allowUnpaidClose: true));
        Assert.Equal("CONTRACT_FINANCIALS_OPEN", draftBlocked.Code);

        // Hủy hóa đơn nháp để chỉ còn công nợ đã phát hành
        var draftInvoice = await db.Invoices.SingleAsync(x => x.Id == draftOneOffId);
        draftInvoice.Status = InvoiceStatus.Cancelled;
        await db.SaveChangesAsync();

        // 2. Mặc định allowUnpaidClose = false vẫn phải chặn công nợ > 0
        var blocked = await Assert.ThrowsAsync<BusinessException>(() =>
            store.CompleteSettlementAsync(contract, "Forfeited", 0, "Giữ cọc", CancellationToken.None));
        Assert.Equal("CONTRACT_FINANCIALS_OPEN", blocked.Code);

        // 3. Bật allowUnpaidClose = true nhưng thiếu lý do -> lỗi validation
        var missingNote = await Assert.ThrowsAsync<BusinessException>(() =>
            store.CompleteSettlementAsync(contract, "Forfeited", 0, null, CancellationToken.None, ownerId, allowUnpaidClose: true));
        Assert.Equal("CONTRACT_SETTLEMENT_INVALID", missingNote.Code);

        // 4. Bật allowUnpaidClose = true + có lý do -> đóng HĐ thành công, lưu đúng OutstandingAmount
        await store.CompleteSettlementAsync(contract, "Forfeited", 0,
            "Giữ cọc do chấm dứt sớm; khách chưa trả kỳ cuối", CancellationToken.None, ownerId, allowUnpaidClose: true);
        var settlement = await db.ContractSettlements.SingleAsync(x => x.ContractId == contractId);
        Assert.Equal(ContractStatus.Terminated, contract.Status);
        Assert.Equal(1_800_000m, settlement.OutstandingAmount);
        Assert.Equal(3_000_000m, settlement.ForfeitedAmount);
        Assert.Equal(0m, settlement.RefundAmount);

        // 5. Sau khi đóng HĐ (Terminated), vẫn ghi nhận thanh toán thu hồi nợ trên hóa đơn đã phát hành được
        var paymentStore = new PaymentStore(db);
        await paymentStore.RecordReceivedAsync(monthlyId, ownerId,
            new(1_800_000m, PaymentMethod.BankTransfer, null, "VCB-DEBT-01", "Thu hồi nợ sau tất toán", Guid.NewGuid()),
            CancellationToken.None, ownerId);
        var remaining = (await db.InvoiceBalances.SingleAsync(x => x.InvoiceId == monthlyId)).RemainingAmount;
        Assert.Equal(0m, remaining);
    }

    [SqlServerFact]
    public async Task Natural_expiry_with_missing_invoice_enters_pending_settlement_and_completes_as_expired()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var today = VietnamDate.Today;
        var endDate = today.AddDays(-1);
        var startDate = new DateOnly(endDate.Year, endDate.Month, 1);
        var ownerId = "natural-expiry-owner";
        var propertyId = Guid.NewGuid();
        var roomId = Guid.NewGuid();
        var contractId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();
        await using (var db = database.CreateContext())
        {
            db.Users.Add(new AppUser { Id = ownerId, UserName = ownerId,
                NormalizedUserName = ownerId.ToUpperInvariant(), PasswordHash = "test-hash",
                Role = UserRoles.Landlord, IsActive = true, CreatedAt = DateTime.UtcNow });
            db.Properties.Add(new Property { Id = propertyId, OwnerUserId = ownerId,
                Name = "Khu hết hạn", Address = "Địa chỉ", IsActive = true, CreatedAt = DateTime.UtcNow });
            db.Rooms.Add(new Room { Id = roomId, PropertyId = propertyId,
                RoomNumber = "B201", BasePrice = 3_000_000, MaxOccupants = 2,
                CreatedAt = DateTime.UtcNow });
            db.TenantProfiles.Add(new TenantProfile { Id = tenantId, FullName = "Người thuê hết hạn",
                CreatedByUserId = ownerId, CreatedAt = DateTime.UtcNow });
            db.Contracts.Add(new Contract { Id = contractId, RoomId = roomId,
                ContractCode = $"CT-{contractId:N}", StartDate = startDate, EndDate = endDate,
                MonthlyRent = 3_000_000, DepositAmount = 0, PaymentDueDay = 5,
                Status = ContractStatus.Active, CreatedAt = DateTime.UtcNow });
            db.ContractTenants.Add(new ContractTenant { Id = Guid.NewGuid(),
                ContractId = contractId, TenantId = tenantId, JoinDate = startDate,
                IsContactPerson = true, CreatedAt = DateTime.UtcNow });
            await db.SaveChangesAsync();
        }

        await using (var db = database.CreateContext())
        {
            var store = new ContractStore(db);
            await store.ExpireDueAsync(today, CancellationToken.None);

            var contract = await db.Contracts.SingleAsync(x => x.Id == contractId);
            Assert.Equal(ContractStatus.PendingSettlement, contract.Status);
            Assert.Equal(endDate, contract.HandoverOn);

            var link = await db.ContractTenants.SingleAsync(x => x.ContractId == contractId);
            Assert.Equal(endDate, link.LeaveDate);

            var room = await new RoomStore(db).GetResultAsync(propertyId, roomId, ownerId, CancellationToken.None);
            Assert.Equal(RoomStatus.Available, room!.Status);
            Assert.Empty(room.Occupants!);

            // Vẫn ghi được chỉ số điện nước kỳ cuối khi đang PendingSettlement
            await store.RecordContractReadingAsync(contract, UtilityType.Electricity,
                (short)endDate.Year, (byte)endDate.Month, 100, 125, CancellationToken.None);
            await store.RecordContractReadingAsync(contract, UtilityType.Water,
                (short)endDate.Year, (byte)endDate.Month, 10, 15, CancellationToken.None);

            // Tạo và phát hành hóa đơn tháng cuối
            var invoices = new InvoiceStore(db);
            var invoiceId = Guid.NewGuid();
            var invoice = new Invoice { Id = invoiceId, ContractId = contractId,
                RoomId = roomId, InvoiceCode = $"INV-{invoiceId:N}",
                InvoiceType = InvoiceType.Monthly, BillingYear = (short)endDate.Year,
                BillingMonth = (byte)endDate.Month, IssueDate = today,
                DueDate = today.AddDays(5), TotalAmount = 3_000_000,
                Status = InvoiceStatus.Draft, CreatedAt = DateTime.UtcNow };
            var item = new InvoiceItem { Id = Guid.NewGuid(), InvoiceId = invoiceId,
                ItemType = InvoiceItemType.Rent, Description = "Tiền phòng", Quantity = 1,
                UnitPrice = 3_000_000, Amount = 3_000_000, CreatedAt = DateTime.UtcNow };
            await invoices.CreateDraftAsync(invoice, [item], ownerId, CancellationToken.None);
            await invoices.IssueAsync(invoiceId, ownerId, CancellationToken.None);

            // Thanh toán đủ rồi hoàn tất tất toán -> chuyển về Expired (không phải Terminated)
            db.Payments.Add(new Payment { Id = Guid.NewGuid(), InvoiceId = invoiceId,
                ClaimedAmount = 3_000_000, VerifiedAmount = 3_000_000, PaymentMethod = PaymentMethod.Cash,
                Status = PaymentStatus.Success, PaidAt = DateTime.UtcNow,
                VerifiedAt = DateTime.UtcNow, VerifiedByUserId = ownerId,
                IdempotencyKey = Guid.NewGuid().ToString("N"), CreatedAt = DateTime.UtcNow });
            await db.SaveChangesAsync();

            await store.CompleteSettlementAsync(contract, "NoDeposit", 0, null, CancellationToken.None, ownerId);
            Assert.Equal(ContractStatus.Expired, contract.Status);
            Assert.Equal(today, contract.ClosedOn);
        }
    }

    [SqlServerFact]
    public async Task Natural_expiry_with_clean_financials_transitions_directly_to_expired()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var today = VietnamDate.Today;
        var endDate = today.AddDays(-1);
        var startDate = new DateOnly(endDate.Year, endDate.Month, 1);
        var ownerId = "clean-expiry-owner";
        var propertyId = Guid.NewGuid();
        var roomId = Guid.NewGuid();
        var contractId = Guid.NewGuid();
        var invoiceId = Guid.NewGuid();
        await using (var db = database.CreateContext())
        {
            db.Users.Add(new AppUser { Id = ownerId, UserName = ownerId,
                NormalizedUserName = ownerId.ToUpperInvariant(), PasswordHash = "test-hash",
                Role = UserRoles.Landlord, IsActive = true, CreatedAt = DateTime.UtcNow });
            db.Properties.Add(new Property { Id = propertyId, OwnerUserId = ownerId,
                Name = "Khu sạch nợ", Address = "Địa chỉ", IsActive = true, CreatedAt = DateTime.UtcNow });
            db.Rooms.Add(new Room { Id = roomId, PropertyId = propertyId,
                RoomNumber = "B202", BasePrice = 2_000_000, MaxOccupants = 2,
                CreatedAt = DateTime.UtcNow });
            db.Contracts.Add(new Contract { Id = contractId, RoomId = roomId,
                ContractCode = $"CT-{contractId:N}", StartDate = startDate, EndDate = endDate,
                MonthlyRent = 2_000_000, DepositAmount = 0, PaymentDueDay = 5,
                Status = ContractStatus.Active, CreatedAt = DateTime.UtcNow });
            db.Invoices.Add(new Invoice { Id = invoiceId, ContractId = contractId,
                RoomId = roomId, InvoiceCode = $"INV-{invoiceId:N}",
                InvoiceType = InvoiceType.Monthly, BillingYear = (short)endDate.Year,
                BillingMonth = (byte)endDate.Month, IssueDate = endDate,
                DueDate = endDate.AddDays(5), TotalAmount = 2_000_000,
                Status = InvoiceStatus.Issued, CreatedAt = DateTime.UtcNow });
            db.Payments.Add(new Payment { Id = Guid.NewGuid(), InvoiceId = invoiceId,
                ClaimedAmount = 2_000_000, VerifiedAmount = 2_000_000, PaymentMethod = PaymentMethod.Cash,
                Status = PaymentStatus.Success, PaidAt = DateTime.UtcNow,
                VerifiedAt = DateTime.UtcNow, VerifiedByUserId = ownerId,
                IdempotencyKey = Guid.NewGuid().ToString("N"), CreatedAt = DateTime.UtcNow });
            await db.SaveChangesAsync();
        }

        await using (var db = database.CreateContext())
        {
            var store = new ContractStore(db);
            await store.ExpireDueAsync(today, CancellationToken.None);

            var contract = await db.Contracts.AsNoTracking().SingleAsync(x => x.Id == contractId);
            Assert.Equal(ContractStatus.Expired, contract.Status);
            Assert.Null(contract.HandoverOn);
        }
    }
}
