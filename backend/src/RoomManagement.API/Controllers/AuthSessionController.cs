using System.IdentityModel.Tokens.Jwt;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using RoomManagement.API.Authentication;
using RoomManagement.API.Common;
using RoomManagement.API.Contracts.Auth;
using RoomManagement.API.Filters;
using RoomManagement.Business.DTOs.Users;

namespace RoomManagement.API.Controllers;

[ApiController]
[Authorize]
[AllowMustChangePassword]
[Route("api/auth")]
public sealed class AuthSessionController : ControllerBase
{
    [HttpPost("refresh")]
    [ProducesResponseType(typeof(LoginResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    public IActionResult Refresh(
        [FromServices] JwtTokenService tokenService,
        [FromServices] IOptions<JwtOptions> jwtOptions,
        [FromServices] TimeProvider clock)
    {
        if (HttpContext.Items["CurrentActiveUser"] is not UserDto activeUser)
        {
            return Unauthorized(ProblemDetailsHelper.Create(
                StatusCodes.Status401Unauthorized,
                "Phiên đăng nhập không hợp lệ",
                "Tài khoản không còn quyền truy cập. Vui lòng đăng nhập lại.",
                code: "SESSION_INVALID"));
        }

        var authTimeClaim = User.FindFirst(JwtRegisteredClaimNames.AuthTime)?.Value;
        var now = clock.GetUtcNow();
        var authTime = long.TryParse(authTimeClaim, out var unixSeconds)
            ? DateTimeOffset.FromUnixTimeSeconds(unixSeconds)
            : now;

        if (now >= authTime.AddHours(jwtOptions.Value.MaxSessionHours))
        {
            return Unauthorized(ProblemDetailsHelper.Create(
                StatusCodes.Status401Unauthorized,
                "Phiên đăng nhập đã hết hạn",
                "Phiên làm việc tối đa đã kết thúc. Vui lòng đăng nhập lại.",
                code: "SESSION_EXPIRED"));
        }

        return Ok(tokenService.Create(activeUser, authTime));
    }
}