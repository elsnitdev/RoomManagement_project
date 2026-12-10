import { apiRequest } from '../apiClient'
import { uploadWithTimeout } from './uploadWithTimeout'

const id = value => encodeURIComponent(value)
const property = propertyId => `/api/properties/${id(propertyId)}`
const room = (propertyId, roomId) => `${property(propertyId)}/rooms/${id(roomId)}`
const meterImport = propertyId => `${property(propertyId)}/meter-reading-import`
const evidencePath = (paymentId, tenant) => `/api/${tenant ? 'me/' : ''}payments/${id(paymentId)}/evidence`
const params = values => {
  const query = new URLSearchParams()
  Object.entries(values).forEach(([key, value]) => {
    if (value !== '' && value !== null && value !== undefined) query.set(key, String(value))
  })
  return query.toString()
}
const data = response => response.data
async function allPages(path, signal, extraParams = {}) {
  const items = []
  for (let page = 1; ; page += 1) {
    const response = await apiRequest(`${path}?${params({ page, pageSize: 100, ...extraParams })}`, { signal })
    items.push(...(response.data || []))
    if (response.meta?.totalPages ? page >= response.meta.totalPages : items.length >= (response.meta?.totalItems ?? response.meta?.total ?? items.length) || !response.data?.length) return { data: items }
  }
}

export const billingApi = {
  properties: (signal) => allPages('/api/properties', signal),
  updatePaymentAccount: (propertyId, body) => apiRequest(`${property(propertyId)}/payment-account`, { method: 'PUT', body }).then(data),
  rooms: (propertyId, signal) => allPages(`${property(propertyId)}/rooms`, signal),
  contracts: (propertyId, signal) => allPages(`${property(propertyId)}/contracts`, signal),
  rates: (propertyId, signal) => apiRequest(`${property(propertyId)}/utility-rates`, { signal }).then(data),
  createRate: (propertyId, body) => apiRequest(`${property(propertyId)}/utility-rates`, { method: 'POST', body }).then(data),
  reviseRate: (propertyId, body) => apiRequest(`${property(propertyId)}/utility-rates/revisions`, { method: 'POST', body }).then(data),
  updateRate: (propertyId, rateId, body) => apiRequest(`${property(propertyId)}/utility-rates/${id(rateId)}`, { method: 'PUT', body }).then(data),
  deleteRate: (propertyId, rateId) => apiRequest(`${property(propertyId)}/utility-rates/${id(rateId)}`, { method: 'DELETE' }),
  readings: (propertyId, roomId, signal) => apiRequest(`${room(propertyId, roomId)}/meter-readings`, { signal }).then(data),
  createReading: (propertyId, roomId, body) => apiRequest(`${room(propertyId, roomId)}/meter-readings`, { method: 'POST', body }).then(data),
  meterImportReadings: (propertyId, period, signal) =>
    apiRequest(`${meterImport(propertyId)}/readings?${params(period)}`, { signal }).then(data),
  meterImportTemplate: (propertyId, period, signal) =>
    apiRequest(`${meterImport(propertyId)}/template?${params(period)}`, { signal, responseType: 'blob' }),
  meterImportPreview: (propertyId, period, file, signal) => {
    const body = new FormData()
    body.append('file', file)
    return apiRequest(`${meterImport(propertyId)}/preview?${params(period)}`, { method: 'POST', body, signal }).then(data)
  },
  meterImportValidate: (propertyId, body, signal) =>
    apiRequest(`${meterImport(propertyId)}/validate`, { method: 'POST', body, signal }).then(data),
  meterImportCommit: (propertyId, body, signal) =>
    apiRequest(`${meterImport(propertyId)}/commit`, { method: 'POST', body, signal }).then(data),
  propertyServices: (propertyId, signal) => apiRequest(`${property(propertyId)}/services`, { signal }).then(data),
  createPropertyService: (propertyId, body) => apiRequest(`${property(propertyId)}/services`, { method: 'POST', body }).then(data),
  updateService: (propertyId, serviceId, body) => apiRequest(`${property(propertyId)}/services/${id(serviceId)}`, { method: 'PUT', body }).then(data),
  roomServices: (propertyId, roomId, signal, contractId) => {
    const query = contractId ? `?${params({ contractId })}` : ''
    return apiRequest(`${room(propertyId, roomId)}/services${query}`, { signal }).then(data)
  },
  assignService: (propertyId, roomId, body) => apiRequest(`${room(propertyId, roomId)}/services`, { method: 'POST', body }).then(data),
  reviseRoomService: (propertyId, roomId, assignmentId, body) => apiRequest(`${room(propertyId, roomId)}/services/${id(assignmentId)}`, { method: 'PUT', body }).then(data),
  invoices: (propertyId, page = 1, signal, roomId, filters = {}) => apiRequest(`${property(propertyId)}/invoices?${params({ page, pageSize: 20, roomId, ...filters })}`, { signal }),
  invoiceAttention: (propertyId, signal) => apiRequest(`${property(propertyId)}/invoices/attention`, { signal }).then(data),
  monthlyRevenue: (propertyId, year, month, signal) => apiRequest(`${property(propertyId)}/invoices/revenue?${params({ year, month })}`, { signal }).then(data),
  periodInvoices: async (propertyId, roomId, year, month, signal) => {
    const items = []
    for (let page = 1; ; page += 1) {
      const response = await apiRequest(`${property(propertyId)}/invoices?${params({ page, pageSize: 100, roomId, year, month })}`, { signal })
      items.push(...(response.data || []))
      if (page >= (response.meta?.totalPages || 1)) return { data: items }
    }
  },
  preview: (propertyId, body) => apiRequest(`${property(propertyId)}/invoices/monthly/preview`, { method: 'POST', body }).then(data),
  monthlyWorklist: (propertyId, year, month, signal) => apiRequest(`${property(propertyId)}/invoices/monthly/worklist?${params({ year, month })}`, { signal }).then(data),
  createMonthly: (propertyId, body) => apiRequest(`${property(propertyId)}/invoices/monthly`, { method: 'POST', body }).then(data),
  closeMonth: (propertyId, body) => apiRequest(`${property(propertyId)}/invoices/monthly/close`, { method: 'POST', body }).then(data),
  issueMonth: (propertyId, body) => apiRequest(`${property(propertyId)}/invoices/monthly/issue`, { method: 'POST', body }).then(data),
  createOneOff: (propertyId, body) => apiRequest(`${property(propertyId)}/invoices/one-off`, { method: 'POST', body }).then(data),
  createDeposit: (contractId) => apiRequest(`/api/contracts/${id(contractId)}/invoices/deposit`, { method: 'POST' }).then(data),
  depositInvoice: (contractId, signal) => apiRequest(`/api/contracts/${id(contractId)}/invoices/deposit`, { signal }).then(data),
  invoice: (invoiceId, signal) => apiRequest(`/api/invoices/${id(invoiceId)}`, { signal }).then(data),
  saveDraftItems: (invoiceId, body) => apiRequest(`/api/invoices/${id(invoiceId)}/draft-items`, { method: 'PUT', body }).then(data),
  adjustments: (invoiceId, signal) => apiRequest(`/api/invoices/${id(invoiceId)}/adjustments`, { signal }).then(data),
  addAdjustment: (invoiceId, body) => apiRequest(`/api/invoices/${id(invoiceId)}/adjustments`, { method: 'POST', body }).then(data),
  issue: (invoiceId, version) => apiRequest(`/api/invoices/${id(invoiceId)}/issue`, {
    method: 'POST', headers: version ? { 'If-Match': `"${version}"` } : undefined,
  }).then(data),
  cancel: (invoiceId) => apiRequest(`/api/invoices/${id(invoiceId)}/cancel`, { method: 'POST' }).then(data),
  myInvoices: (page = 1, signal, filters = {}) => apiRequest(`/api/me/invoices?${params({ page, pageSize: filters.pageSize || 20, year: filters.year, month: filters.month })}`, { signal }),
  allMyInvoices: (signal, filters = {}) => allPages('/api/me/invoices', signal, filters),
  myInvoice: (invoiceId, signal) => apiRequest(`/api/me/invoices/${id(invoiceId)}`, { signal }).then(data),
  myPaymentAccount: (invoiceId, signal) => apiRequest(`/api/me/invoices/${id(invoiceId)}/payment-account`, { signal }).then(data),
  myPayments: (invoiceId, signal) => apiRequest(`/api/me/invoices/${id(invoiceId)}/payments`, { signal }).then(data),
  submitPayment: (invoiceId, body) => apiRequest(`/api/me/invoices/${id(invoiceId)}/payments`, { method: 'POST', body }).then(data),
  landlordPayments: (invoiceId, signal) => apiRequest(`/api/invoices/${id(invoiceId)}/payments`, { signal }).then(data),
  reviewPayment: (paymentId, body) => apiRequest(`/api/payments/${id(paymentId)}/review`, { method: 'POST', body }).then(data),
  recordReceived: (invoiceId, body) => apiRequest(`/api/invoices/${id(invoiceId)}/payments/received`, { method: 'POST', body }).then(data),
  overpaymentRefunds: (invoiceId, signal) => apiRequest(`/api/invoices/${id(invoiceId)}/overpayment-refunds`, { signal }).then(data),
  recordOverpaymentRefund: (invoiceId, body) => apiRequest(`/api/invoices/${id(invoiceId)}/overpayment-refunds`, { method: 'POST', body }).then(data),
  paymentEvidence: (paymentId, signal, tenant = false) => apiRequest(evidencePath(paymentId, tenant), { signal }).then(data),
  uploadPaymentEvidence: async (paymentId, selection, timeoutMs = 20000, tenant = false) => {
    const body = new FormData()
    body.append('imageId', selection.id)
    body.append('file', selection.file)
    return data(await uploadWithTimeout(signal =>
      apiRequest(evidencePath(paymentId, tenant), { method: 'POST', body, signal }), timeoutMs))
  },
  paymentEvidenceContent: (paymentId, imageId, signal, tenant = false) => apiRequest(`${evidencePath(paymentId, tenant)}/${id(imageId)}/content`, { signal, responseType: 'blob' }),
}
