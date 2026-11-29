using Microsoft.EntityFrameworkCore;
using RoomManagement.Business.DTOs;
using RoomManagement.Business.Errors;
using RoomManagement.Business.Services;
using RoomManagement.Data;
using RoomManagement.Domain;
using RoomManagement.Domain.Entities;
using RoomManagement.Domain.Enums;
using Xunit.Abstractions;

namespace RoomManagement.Tests;

public sealed class TenantPaymentTests(ITestOutputHelper output)
{
    [SqlServerFact]
    public async Task Future_members_can_view_deposit_and_only_see_their_own_pending_claims()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var invoiceId = await SeedAsync(database);
        await using var context = database.CreateContext();
        var invoices = new InvoiceStore(context);
        Assert.NotNull(await invoices.GetTenantDetailAsync(invoiceId, "deposit-tenant-a", CancellationToken.None));
        Assert.NotNull(await invoices.GetTenantDetailAsync(invoiceId, "deposit-tenant-b", CancellationToken.None));
        Assert.Null(await invoices.GetTenantDetailAsync(invoiceId, "deposit-stranger", CancellationToken.None));

        var payments = new PaymentService(new PaymentStore(context));
        var request = new DeclareTenantPaymentInput(500_000m, PaymentMethod.BankTransfer,
            DateTimeOffset.UtcNow.AddMinutes(-5), "TXN-TEST-001", "Đã chuyển khoản", Guid.NewGuid());
        var first = await payments.DeclareTenantAsync(invoiceId, "deposit-tenant-a", request, CancellationToken.None);
        var retry = await payments.DeclareTenantAsync(invoiceId, "deposit-tenant-a", request, CancellationToken.None);
        Assert.Equal(first.Id, retry.Id);
        Assert.Equal(PaymentStatus.Pending, first.Status);
        Assert.Null(first.VerifiedAmount);
        Assert.Equal("deposit-tenant-a", first.SubmittedByUserId);
        Assert.Single(await payments.ListTenantAsync(invoiceId, "deposit-tenant-a", CancellationToken.None));
        Assert.Empty(await payments.ListTenantAsync(invoiceId, "deposit-tenant-b", CancellationToken.None));
        Assert.Equal(1_000_000m,
            (await context.InvoiceBalances.SingleAsync(x => x.InvoiceId == invoiceId)).RemainingAmount);

        var changed = await Assert.ThrowsAsync<BusinessException>(() =>
            payments.DeclareTenantAsync(invoiceId, "deposit-tenant-a", request with { Amount = 600_000m },
                CancellationToken.None));
        Assert.Equal("PAYMENT_IDEMPOTENCY_CONFLICT", changed.Code);
        var stranger = await Assert.ThrowsAsync<BusinessException>(() =>
            payments.DeclareTenantAsync(invoiceId, "deposit-stranger", request with
            {
                IdempotencyKey = Guid.NewGuid()
            }, CancellationToken.None));
        Assert.Equal("INVOICE_NOT_FOUND", stranger.Code);
    }

    [SqlServerFact]
    public async Task Pending_payment_evidence_is_scoped_to_submitter_and_limited_under_concurrent_uploads()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var invoiceId = await SeedAsync(database);
        const string submitter = "deposit-tenant-a";
        var ct = CancellationToken.None;
        await using var context = database.CreateContext();
        var payment = await new PaymentService(new PaymentStore(context)).DeclareTenantAsync(invoiceId, submitter,
            new DeclareTenantPaymentInput(100_000m, PaymentMethod.BankTransfer,
                DateTimeOffset.UtcNow.AddMinutes(-5), null, null, Guid.NewGuid()), ct);
        var store = new PaymentEvidenceStore(context);
        Assert.True(await store.TenantOwnsPaymentAsync(payment.Id, submitter, ct));
        Assert.False(await store.TenantOwnsPaymentAsync(payment.Id, "deposit-tenant-b", ct));
        Assert.True(await store.OwnsPaymentAsync(payment.Id, "deposit-owner", confirmedOnly: false, ct));
        Assert.False(await store.OwnsPaymentAsync(payment.Id, "deposit-owner", confirmedOnly: true, ct));

        var firstId = Guid.NewGuid();
        Assert.True(await SaveAsync(firstId));
        var added = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => SaveAsync(Guid.NewGuid())));
        Assert.Equal(3, added.Count(saved => saved));
        Assert.True(await SaveAsync(firstId));
        Assert.Equal(4, (await store.ListAsync(payment.Id, ct)).Count);

        async Task<bool> SaveAsync(Guid imageId)
        {
            await using var uploadContext = database.CreateContext();
            var uploads = new PaymentEvidenceStore(uploadContext);
            try
            {
                await uploads.AddOrGetAsync(new PaymentEvidence
                {
                    Id = imageId,
                    PaymentId = payment.Id,
                    UploadedByUserId = submitter,
                    BlobName = $"test/{Guid.NewGuid():N}.png",
                    OriginalFileName = "test.png",
                    ContentType = "image/png",
                    Sha256 = new string('0', 64),
                    SizeBytes = 1,
                    CreatedAt = DateTime.UtcNow
                }, ct);
                return true;
            }
            catch (BusinessException ex) when (ex.Code == "EVIDENCE_LIMIT")
            {
                return false;
            }
        }
    }

    [SqlServerFact]
    public async Task Cash_claim_is_pending_and_paid_invoice_rejects_new_claim()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var invoiceId = await SeedAsync(database);
        await using (var context = database.CreateContext())
        {
            var payments = new PaymentService(new PaymentStore(context));
            var cash = await payments.DeclareTenantAsync(invoiceId, "deposit-tenant-a",
                new DeclareTenantPaymentInput(1_000_000m, PaymentMethod.Cash,
                    DateTimeOffset.UtcNow.AddMinutes(-2), null, "Đã giao tiền mặt", Guid.NewGuid()),
                CancellationToken.None);
            Assert.Equal(PaymentStatus.Pending, cash.Status);
        }
        await using (var context = database.CreateContext())
        {
            context.Payments.Add(new Payment
            {
                Id = Guid.NewGuid(), InvoiceId = invoiceId, ClaimedAmount = 1_000_000m,
                VerifiedAmount = 1_000_000m, PaymentMethod = PaymentMethod.Cash,
                Status = PaymentStatus.Success, PaidAt = DateTime.UtcNow.AddMinutes(-1),
                VerifiedAt = DateTime.UtcNow, VerifiedByUserId = "deposit-owner",
                SubmittedByUserId = "deposit-owner", IdempotencyKey = $"test-paid:{Guid.NewGuid():N}",
                CreatedAt = DateTime.UtcNow
            });
            await context.SaveChangesAsync();
        }
        await using (var context = database.CreateContext())
        {
            var payments = new PaymentService(new PaymentStore(context));
            var error = await Assert.ThrowsAsync<BusinessException>(() =>
                payments.DeclareTenantAsync(invoiceId, "deposit-tenant-b",
                    new DeclareTenantPaymentInput(100_000m, PaymentMethod.Cash,
                        DateTimeOffset.UtcNow.AddMinutes(-1), null, null, Guid.NewGuid()),
                    CancellationToken.None));
            Assert.Equal("INVOICE_ALREADY_PAID", error.Code);
        }
    }

    [SqlServerFact]
    public async Task Former_member_keeps_deposit_history_but_cannot_declare_another_deposit_payment()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var invoiceId = await SeedAsync(database);
        var claim = new DeclareTenantPaymentInput(100_000m, PaymentMethod.Cash,
            DateTimeOffset.UtcNow.AddMinutes(-5), null, null, Guid.NewGuid());
        await using (var context = database.CreateContext())
        {
            var payments = new PaymentService(new PaymentStore(context));
            await payments.DeclareTenantAsync(invoiceId, "deposit-tenant-a", claim, CancellationToken.None);
            var link = await (from member in context.ContractTenants
                              join profile in context.TenantProfiles on member.TenantId equals profile.Id
                              where profile.UserId == "deposit-tenant-a"
                              select member).SingleAsync();
            var contract = await context.Contracts.SingleAsync(x => x.Id == link.ContractId);
            contract.StartDate = VietnamDate.Today.AddDays(-10);
            link.JoinDate = VietnamDate.Today.AddDays(-10);
            link.LeaveDate = VietnamDate.Today.AddDays(-1);
            await context.SaveChangesAsync();
        }
        await using (var context = database.CreateContext())
        {
            var invoices = new InvoiceStore(context);
            Assert.NotNull(await invoices.GetTenantDetailAsync(invoiceId, "deposit-tenant-a", CancellationToken.None));
            Assert.False(await invoices.CanTenantDeclarePaymentAsync(invoiceId, "deposit-tenant-a", VietnamDate.Today, default));
            var payments = new PaymentService(new PaymentStore(context));
            Assert.Single(await payments.ListTenantAsync(invoiceId, "deposit-tenant-a", CancellationToken.None));
            var retry = await payments.DeclareTenantAsync(invoiceId, "deposit-tenant-a", claim, CancellationToken.None);
            Assert.Equal(PaymentStatus.Pending, retry.Status);
            var error = await Assert.ThrowsAsync<BusinessException>(() =>
                payments.DeclareTenantAsync(invoiceId, "deposit-tenant-a", claim with
                {
                    IdempotencyKey = Guid.NewGuid()
                }, CancellationToken.None));
            Assert.Equal("PAYMENT_MEMBERSHIP_ENDED", error.Code);
            output.WriteLine($"Former tenant | deposit | canDeclare=False | retry={retry.Status} | new claim={error.Code}");
        }
    }

    [SqlServerFact]
    public async Task Former_member_can_declare_final_invoice_and_settlement_fee_with_outstanding_balance()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var invoiceId = await SeedAsync(database);
        const string tenant = "deposit-tenant-a";
        var handover = VietnamDate.Today.AddDays(-1);
        var feeId = Guid.NewGuid();
        await using var context = database.CreateContext();
        var invoice = await context.Invoices.SingleAsync(x => x.Id == invoiceId);
        var contract = await context.Contracts.SingleAsync(x => x.Id == invoice.ContractId);
        contract.StartDate = handover.AddDays(-10);
        contract.EndDate = handover;
        contract.HandoverOn = handover;
        contract.Status = ContractStatus.PendingSettlement;
        foreach (var member in await context.ContractTenants.Where(x => x.ContractId == contract.Id).ToListAsync())
        {
            member.JoinDate = contract.StartDate;
            member.LeaveDate = handover;
        }
        invoice.InvoiceType = InvoiceType.Monthly;
        invoice.BillingYear = (short)handover.Year;
        invoice.BillingMonth = (byte)handover.Month;
        context.Invoices.Add(new Invoice
        {
            Id = feeId, ContractId = contract.Id, RoomId = invoice.RoomId, InvoiceCode = $"ONE-{feeId:N}",
            InvoiceType = InvoiceType.Damage, IssueDate = VietnamDate.Today, DueDate = VietnamDate.Today,
            TotalAmount = 250_000m, Status = InvoiceStatus.Issued, CreationSource = "EarlyExitSettlement",
            SettlementOperationKey = feeId.ToString("N"), SettlementRequestHash = new string('A', 64),
            SettlementChargeFingerprint = new string('B', 64), CreatedAt = DateTime.UtcNow
        });
        await context.SaveChangesAsync();

        var invoices = new InvoiceStore(context);
        var store = new PaymentStore(context);
        var payments = new PaymentService(store);
        var claim = new DeclareTenantPaymentInput(300_000m, PaymentMethod.Cash,
            DateTimeOffset.UtcNow.AddMinutes(-1), null, null, Guid.NewGuid());
        output.WriteLine($"Handover={handover:yyyy-MM-dd}; today={VietnamDate.Today:yyyy-MM-dd}");
        var initialCanDeclare = await invoices.CanTenantDeclarePaymentAsync(invoiceId, tenant, VietnamDate.Today, default);
        Assert.True(initialCanDeclare);
        var monthlyClaim = await payments.DeclareTenantAsync(invoiceId, tenant, claim, default);
        Assert.Equal(PaymentStatus.Pending, monthlyClaim.Status);
        var ownerPayment = Assert.Single(await store.ListOwnedAsync(invoiceId, "deposit-owner", default));
        Assert.Equal(monthlyClaim.Id, ownerPayment.Payment.Id);
        output.WriteLine($"PendingSettlement | monthly due 1000000 | claim 300000 | canDeclare={initialCanDeclare} | tenant={monthlyClaim.Status}, owner={ownerPayment.Payment.Status}");

        contract.Status = ContractStatus.Terminated;
        contract.ClosedOn = VietnamDate.Today;
        await context.SaveChangesAsync();
        var feeCanDeclare = await invoices.CanTenantDeclarePaymentAsync(feeId, tenant, VietnamDate.Today, default);
        Assert.True(feeCanDeclare);
        var tooHigh = await Assert.ThrowsAsync<BusinessException>(() =>
            payments.DeclareTenantAsync(feeId, tenant, claim with { IdempotencyKey = Guid.NewGuid() }, default));
        Assert.Equal("PAYMENT_EXCEEDS_AMOUNT_DUE", tooHigh.Code);
        output.WriteLine($"Terminated | damage due 250000 | claim 300000 | canDeclare={feeCanDeclare} | {tooHigh.Code}");
        var feeClaim = await payments.DeclareTenantAsync(feeId, tenant,
            claim with { Amount = 250_000m, IdempotencyKey = Guid.NewGuid() }, default);
        Assert.Equal(PaymentStatus.Pending, feeClaim.Status);
        output.WriteLine($"Terminated | damage due 250000 | claim 250000 | {feeClaim.Status}");

        var strangerCanDeclare = await invoices.CanTenantDeclarePaymentAsync(feeId, "deposit-stranger", VietnamDate.Today, default);
        Assert.False(strangerCanDeclare);
        var stranger = await Assert.ThrowsAsync<BusinessException>(() => payments.DeclareTenantAsync(feeId,
            "deposit-stranger", claim with { Amount = 250_000m, IdempotencyKey = Guid.NewGuid() }, default));
        Assert.Equal("INVOICE_NOT_FOUND", stranger.Code);
        output.WriteLine($"Unrelated tenant | damage claim 250000 | canDeclare={strangerCanDeclare} | {stranger.Code}");

        await store.ReviewAsync(feeClaim.Id, "deposit-owner", new(PaymentStatus.Success, 250_000m, "Đã đối soát"), default);
        var settledCanDeclare = await invoices.CanTenantDeclarePaymentAsync(feeId, tenant, VietnamDate.Today, default);
        Assert.False(settledCanDeclare);
        var settled = await Assert.ThrowsAsync<BusinessException>(() => payments.DeclareTenantAsync(feeId, tenant,
            claim with { Amount = 1_000m, IdempotencyKey = Guid.NewGuid() }, default));
        Assert.Equal("INVOICE_ALREADY_PAID", settled.Code);
        output.WriteLine($"Damage fully paid | new claim 1000 | canDeclare={settledCanDeclare} | {settled.Code}");
    }

    [SqlServerFact]
    public async Task Duplicate_transaction_code_is_rejected_across_both_payment_entry_points()
    {
        await using var database = await SqlServerDatabase.CreateAsync();
        var invoiceId = await SeedAsync(database);
        var paidAt = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.AddMinutes(-1).ToUnixTimeSeconds());
        var tenantA = new DeclareTenantPaymentInput(100_000m, PaymentMethod.BankTransfer, paidAt, "  TX-A  ", null, Guid.NewGuid());
        var ownerB = new RecordReceivedPaymentInput(100_000m, PaymentMethod.BankTransfer, paidAt, "TX-B", null, Guid.NewGuid());

        var pending = await Declare(tenantA);
        var pendingRetry = await Declare(tenantA);
        Assert.Equal(PaymentStatus.Pending, pending.Status);
        Assert.Equal(pending.Id, pendingRetry.Id);
        Assert.Equal("TX-A", pending.TransactionCode);
        output.WriteLine($"Tenant TX-A with surrounding spaces | initial={pending.Status} | stored={pending.TransactionCode} | retry same id={pending.Id == pendingRetry.Id}");
        await AssertDuplicate("Owner TX-A after pending tenant", () => Record(ownerB with { TransactionCode = "TX-A" }));

        var recorded = await Record(ownerB);
        var recordedRetry = await Record(ownerB);
        Assert.Equal(PaymentStatus.Success, recorded.Status);
        Assert.Equal(recorded.Id, recordedRetry.Id);
        output.WriteLine($"Owner TX-B | initial={recorded.Status} | retry same id={recorded.Id == recordedRetry.Id}");
        await AssertDuplicate("Tenant TX-B after confirmed owner", () => Declare(tenantA with { TransactionCode = "TX-B", IdempotencyKey = Guid.NewGuid() }));

        var race = await Task.WhenAll(
            Attempt(() => Declare(tenantA with { TransactionCode = "TX-C", IdempotencyKey = Guid.NewGuid() })),
            Attempt(() => Record(ownerB with { TransactionCode = "TX-C", IdempotencyKey = Guid.NewGuid() })));
        Assert.Single(race, x => x == "PAYMENT_DUPLICATE");
        Assert.Single(race, x => x is "Success" or "Pending");
        await using var verify = database.CreateContext();
        var persisted = await verify.Payments.CountAsync(x => x.InvoiceId == invoiceId && x.TransactionCode == "TX-C");
        Assert.Equal(1, persisted);
        output.WriteLine($"Simultaneous tenant and owner TX-C | tenant={race[0]} | owner={race[1]} | rows={persisted}");

        async Task<Payment> Declare(DeclareTenantPaymentInput input)
        {
            await using var db = database.CreateContext();
            return await new PaymentService(new PaymentStore(db)).DeclareTenantAsync(invoiceId, "deposit-tenant-a", input, default);
        }

        async Task<Payment> Record(RecordReceivedPaymentInput input)
        {
            await using var db = database.CreateContext();
            return (await new PaymentStore(db).RecordReceivedAsync(invoiceId, "deposit-owner", input, default)).Payment;
        }

        async Task AssertDuplicate(string scenario, Func<Task<Payment>> submit)
        {
            var duplicate = await Assert.ThrowsAsync<BusinessException>(submit);
            Assert.Equal("PAYMENT_DUPLICATE", duplicate.Code);
            Assert.Equal(BusinessErrorType.Conflict, duplicate.Type);
            Assert.Equal("Mã giao dịch này đã được sử dụng cho một khoản thanh toán.", duplicate.Message);
            output.WriteLine($"{scenario} | {duplicate.Type} | {duplicate.Code} | {duplicate.Message}");
        }

        static async Task<string> Attempt(Func<Task<Payment>> submit)
        {
            try { return (await submit()).Status.ToString(); }
            catch (BusinessException ex) when (ex.Code == "PAYMENT_DUPLICATE") { return ex.Code; }
        }
    }

    private static async Task<Guid> SeedAsync(SqlServerDatabase database)
    {
        const string ownerId = "deposit-owner";
        var propertyId = Guid.NewGuid();
        var roomId = Guid.NewGuid();
        var contractId = Guid.NewGuid();
        var invoiceId = Guid.NewGuid();
        var today = VietnamDate.Today;
        var start = today.AddMonths(1);
        var end = new DateOnly(start.Year, start.Month,
            DateTime.DaysInMonth(start.Year, start.Month));
        await using var context = database.CreateContext();
        foreach (var (id, role) in new[]
        {
            (ownerId, UserRoles.Landlord),
            ("deposit-tenant-a", UserRoles.Tenant),
            ("deposit-tenant-b", UserRoles.Tenant),
            ("deposit-stranger", UserRoles.Tenant)
        })
            context.Users.Add(new AppUser
            {
                Id = id, UserName = id, NormalizedUserName = id.ToUpperInvariant(),
                PasswordHash = "test-hash", Role = role, IsActive = true,
                CreatedAt = DateTime.UtcNow
            });
        context.Properties.Add(new Property
        {
            Id = propertyId, OwnerUserId = ownerId, Name = "Khu thử thanh toán",
            Address = "Địa chỉ thử", IsActive = true, CreatedAt = DateTime.UtcNow
        });
        context.Rooms.Add(new Room
        {
            Id = roomId, PropertyId = propertyId, RoomNumber = "A101",
            BasePrice = 3_000_000m, MaxOccupants = 2, CreatedAt = DateTime.UtcNow
        });
        context.Contracts.Add(new Contract
        {
            Id = contractId, ContractCode = $"CT-{contractId:N}", RoomId = roomId,
            StartDate = start, EndDate = end, MonthlyRent = 3_000_000m,
            DepositAmount = 1_000_000m, Status = ContractStatus.Draft,
            CreatedAt = DateTime.UtcNow
        });
        foreach (var id in new[] { "deposit-tenant-a", "deposit-tenant-b" })
        {
            var profileId = Guid.NewGuid();
            context.TenantProfiles.Add(new TenantProfile
            {
                Id = profileId, UserId = id, CreatedByUserId = ownerId,
                FullName = id, PhoneNumber = "0900000011", CreatedAt = DateTime.UtcNow
            });
            context.ContractTenants.Add(new ContractTenant
            {
                Id = Guid.NewGuid(), ContractId = contractId, TenantId = profileId,
                JoinDate = start, CreatedAt = DateTime.UtcNow
            });
        }
        context.Invoices.Add(new Invoice
        {
            Id = invoiceId, ContractId = contractId, RoomId = roomId,
            InvoiceCode = $"DEP-{invoiceId:N}", InvoiceType = InvoiceType.Deposit,
            IssueDate = today, DueDate = start, TotalAmount = 1_000_000m,
            Status = InvoiceStatus.Issued, CreatedAt = DateTime.UtcNow
        });
        context.InvoiceItems.Add(new InvoiceItem
        {
            Id = Guid.NewGuid(), InvoiceId = invoiceId, ItemType = InvoiceItemType.Deposit,
            Description = "Tiền đặt cọc", Quantity = 1, UnitPrice = 1_000_000m,
            Amount = 1_000_000m, CreatedAt = DateTime.UtcNow
        });
        await context.SaveChangesAsync();
        return invoiceId;
    }
}
