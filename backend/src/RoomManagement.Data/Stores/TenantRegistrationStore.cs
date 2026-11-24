using System.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using RoomManagement.Business.Exceptions;
using RoomManagement.Business.Interfaces;
using RoomManagement.Domain.Entities;

namespace RoomManagement.Data.Stores;

public sealed class TenantRegistrationStore : ITenantRegistrationStore
{
    private readonly RoomManagementDbContext db;
    public TenantRegistrationStore(RoomManagementDbContext db) => this.db = db;

    public async Task SelfRegisterAsync(AppUser user, TenantProfile profile, CancellationToken ct = default)
    {
        try
        {
            await using var transaction = db.Database.CurrentTransaction is null
                ? await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct)
                : null;

            var conflict = await db.Users.AsNoTracking().AnyAsync(u =>
                u.NormalizedUserName == user.NormalizedUserName ||
                (user.NormalizedEmail != null && u.NormalizedEmail == user.NormalizedEmail) ||
                (u.DeletedAt == null && u.PhoneNumber == user.PhoneNumber) ||
                u.CitizenId == user.CitizenId, ct);

            if (conflict)
            {
                throw new AppConflictException(
                    "Không thể đăng ký với thông tin đã nhập. Nếu bạn đã có tài khoản, vui lòng đăng nhập.",
                    "TENANT_REGISTRATION_CONFLICT");
            }

            db.Users.Add(user);
            db.TenantProfiles.Add(profile);
            await db.SaveChangesAsync(ct);
            if (transaction is not null) await transaction.CommitAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 2601 or 2627 or 1205 })
        {
            throw new AppConflictException(
                "Không thể đăng ký với thông tin đã nhập. Nếu bạn đã có tài khoản, vui lòng đăng nhập.",
                "TENANT_REGISTRATION_CONFLICT");
        }
        catch (SqlException ex) when (ex.Number == 1205)
        {
            throw new AppConflictException(
                "Không thể đăng ký với thông tin đã nhập. Nếu bạn đã có tài khoản, vui lòng đăng nhập.",
                "TENANT_REGISTRATION_CONFLICT");
        }
    }
}
