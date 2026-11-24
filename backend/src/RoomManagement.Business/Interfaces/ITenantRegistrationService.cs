using RoomManagement.Business.DTOs.Users;

namespace RoomManagement.Business.Interfaces;

public interface ITenantRegistrationService
{
    Task<UserDto> SelfRegisterAsync(SelfRegisterTenantDto dto, DateTime emailVerifiedAt, CancellationToken ct = default);
}
