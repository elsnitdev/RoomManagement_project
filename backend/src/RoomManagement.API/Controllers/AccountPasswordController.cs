using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using RoomManagement.API.Common;
using RoomManagement.API.Contracts.Auth;
using RoomManagement.API.Contracts.Common;
using RoomManagement.API.Contracts.Users;
using RoomManagement.API.Filters;
using RoomManagement.Business.Interfaces;
using RoomManagement.Business.Services;

namespace RoomManagement.API.Controllers;

[ApiController]
[Authorize]
[AllowMustChangePassword]
[Route("api/auth")]
public sealed class AccountPasswordController : ControllerBase
{
    [HttpPost("change-password/otp")]
    [EnableRateLimiting("password-otp")]
    [ProducesResponseType(typeof(ApiResponse<PasswordOtpReceipt>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status422UnprocessableEntity)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status503ServiceUnavailable)]
    public async Task<IActionResult> RequestChangePasswordOtp(
        [FromServices] PasswordOtpService passwordOtpService,
        CancellationToken cancellationToken)
    {
        var userId = User.FindFirst("sub")?.Value;
        if (string.IsNullOrWhiteSpace(userId))
            return Unauthorized();

        var receipt = await passwordOtpService.RequestChangePasswordOtpAsync(userId, cancellationToken);
        if (receipt is not null)
            return Ok(new { data = receipt });

        return StatusCode(StatusCodes.Status503ServiceUnavailable, ProblemDetailsHelper.Create(
            StatusCodes.Status503ServiceUnavailable,
            "Chưa gửi được email",
            "Không thể gửi mã xác minh lúc này. Vui lòng thử lại sau.",
            code: "EMAIL_OTP_DELIVERY_FAILED"));
    }

    [HttpPost("change-password")]
    [ProducesResponseType(typeof(ApiResponse<UserResponse>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> ChangePassword(
        [FromBody] ChangePasswordRequest request,
        [FromServices] IAuthenticationService authenticationService,
        CancellationToken cancellationToken)
    {
        var userId = User.FindFirst("sub")?.Value;
        if (string.IsNullOrWhiteSpace(userId))
            return Unauthorized();

        var updated = await authenticationService.ChangePasswordAsync(
            userId,
            request.CurrentPassword,
            request.NewPassword,
            request.ConfirmPassword,
            request.ChallengeId,
            request.OtpCode,
            cancellationToken);

        return Ok(new ApiResponse<UserResponse>(UserResponse.FromDto(updated)));
    }
}
