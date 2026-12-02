import { apiRequest } from "../apiClient";

export function login(credentials) {
  return apiRequest("/api/auth/login", {
    method: "POST",
    body: credentials,
    auth: false,
  });
}
export function refreshSession() {
  return apiRequest("/api/auth/refresh", {
    method: "POST",
  });
}
export function registerLandlord(data) {
  return apiRequest("/api/auth/register-landlord", {
    method: "POST",
    body: data,
    auth: false,
  });
}

export function requestRegistrationEmailCode(data) {
  return apiRequest("/api/auth/registration-email/request", {
    method: "POST",
    body: data,
    auth: false,
  });
}

export function registerTenant(data) {
  return apiRequest("/api/auth/register-tenant", {
    method: "POST",
    body: data,
    auth: false,
  });
}

export function changePassword(data) {
  return apiRequest("/api/auth/change-password", {
    method: "POST",
    body: data,
  });
}

export function requestChangePasswordOtp() {
  return apiRequest("/api/auth/change-password/otp", {
    method: "POST",
  });
}

export function requestForgotPasswordOtp(email) {
  return apiRequest("/api/auth/forgot-password/request", {
    method: "POST",
    body: { email },
    auth: false,
  });
}

export function resetPasswordWithOtp(data) {
  return apiRequest("/api/auth/forgot-password/reset", {
    method: "POST",
    body: data,
    auth: false,
  });
}
