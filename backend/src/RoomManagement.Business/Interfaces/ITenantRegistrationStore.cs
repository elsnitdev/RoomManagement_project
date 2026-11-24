using RoomManagement.Domain.Entities;

namespace RoomManagement.Business.Interfaces;

public interface ITenantRegistrationStore
{
    Task SelfRegisterAsync(AppUser user, TenantProfile profile, CancellationToken ct = default);
}
