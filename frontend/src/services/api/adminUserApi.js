import { apiRequest } from '../apiClient'
import { invalidateApiCache } from '../apiCache'

const pendingPath = id => `/api/admin/users/pending-landlords/${encodeURIComponent(id)}`

export function getAdminOverview(options = {}) {
  return apiRequest('/api/admin/overview', options)
}

export function getPendingLandlords(options = {}) {
  return apiRequest('/api/admin/users/pending-landlords', options)
}

export async function approveLandlord(id) {
  const result = await apiRequest(`${pendingPath(id)}/approve`, { method: 'POST' })
  invalidateApiCache('admin:pending-landlords')
  return result
}

export async function rejectLandlord(id, reason) {
  const result = await apiRequest(`${pendingPath(id)}/reject`, {
    method: 'POST',
    body: { reason },
  })
  invalidateApiCache('admin:pending-landlords')
  return result
}

export async function reapproveLandlord(id, reason) {
  const result = await apiRequest(`/api/admin/users/landlords/${encodeURIComponent(id)}/reapprove`, {
    method: 'POST',
    body: { reason },
  })
  invalidateApiCache('admin:reviews')
  invalidateApiCache('admin:users')
  invalidateApiCache('admin:pending-landlords')
  invalidateApiCache('admin:overview')
  return result
}

export async function createUser(data) {
  const result = await apiRequest('/api/admin/users', {
    method: 'POST',
    body: data,
  })
  invalidateApiCache('admin:users')
  invalidateApiCache('admin:overview')
  return result
}

export function listUsers({ role = '', keyword = '', isActive = null, page = 1, pageSize = 10 } = {}, options = {}) {
  const params = new URLSearchParams()
  if (role) params.set('role', role)
  if (keyword && keyword.trim()) params.set('keyword', keyword.trim())
  if (typeof isActive === 'boolean') params.set('isActive', String(isActive))
  if (page) params.set('page', String(page))
  if (pageSize) params.set('pageSize', String(pageSize))
  const qs = params.toString()
  return apiRequest(qs ? `/api/admin/users?${qs}` : '/api/admin/users', options)
}

export async function lockUser(id) {
  const result = await apiRequest(`/api/admin/users/${encodeURIComponent(id)}/lock`, { method: 'POST' })
  invalidateApiCache('admin:users')
  invalidateApiCache('admin:overview')
  return result
}

export async function unlockUser(id) {
  const result = await apiRequest(`/api/admin/users/${encodeURIComponent(id)}/unlock`, { method: 'POST' })
  invalidateApiCache('admin:users')
  invalidateApiCache('admin:overview')
  return result
}

export async function deleteUser(id) {
  const result = await apiRequest(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' })
  invalidateApiCache('admin:users')
  invalidateApiCache('admin:overview')
  return result
}

export async function updateUser(id, payload) {
  const result = await apiRequest(`/api/admin/users/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  })
  invalidateApiCache('admin:users')
  return result
}
