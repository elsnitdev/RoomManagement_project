import { useEffect, useState } from 'react'
import { calcProratedRent, formatMoney, todayVN } from './earlyExitHelpers'

function calcUsage(prevRaw, currRaw) {
  if (prevRaw === '' || currRaw === '' || prevRaw == null || currRaw == null) return null
  const prev = Number(prevRaw)
  const curr = Number(currRaw)
  if (!Number.isFinite(prev) || !Number.isFinite(curr) || curr < prev) return null
  return Number((curr - prev).toFixed(2))
}

export default function Step1Handover({
  contract, pendingMoveOut, handoverOn, onHandoverOnChange,
  period, periodStart, prerequisites, readingPeriod, entryPrerequisites,
  missingRates, rateError, rateInputs, onRateInputChange, onSaveMissingRate,
  readingFor, onSavePeriodReadings, onConfirmHandover, onNextStep, onRefresh,
  navigate, propertyId, busy,
}) {
  const elecSaved = entryPrerequisites?.value?.electricityReading
  const waterSaved = entryPrerequisites?.value?.waterReading
  const elecOpen = entryPrerequisites?.value?.electricityPreviousValue
  const waterOpen = entryPrerequisites?.value?.waterPreviousValue

  const [elecPrev, setElecPrev] = useState('')
  const [elecCurr, setElecCurr] = useState('')
  const [waterPrev, setWaterPrev] = useState('')
  const [waterCurr, setWaterCurr] = useState('')

  useEffect(() => {
    setElecPrev(elecOpen != null ? String(elecOpen) : '')
    setElecCurr(elecSaved ? String(elecSaved.currentValue) : '')
    setWaterPrev(waterOpen != null ? String(waterOpen) : '')
    setWaterCurr(waterSaved ? String(waterSaved.currentValue) : '')
  }, [readingPeriod.year, readingPeriod.month, elecOpen, waterOpen, elecSaved?.id, waterSaved?.id])

  const maxDate = contract.endDate && contract.endDate < todayVN() ? contract.endDate : todayVN()
  const prorated = calcProratedRent(contract.monthlyRent, handoverOn)
  const previousBlocked = !prerequisites || prerequisites.error || prerequisites.value.missingPeriods.length > 0
  const finalReady = !previousBlocked && Boolean(readingFor('Electricity')) && Boolean(readingFor('Water'))
  const entryBlocked = !prerequisites || prerequisites.error || !entryPrerequisites || entryPrerequisites.error || entryPrerequisites.value.missingPeriods.length > 0
  const needReadingEntry = !elecSaved || !waterSaved

  const elecPrevValue = elecSaved ? elecSaved.previousValue : elecPrev
  const elecCurrValue = elecSaved ? elecSaved.currentValue : elecCurr
  const waterPrevValue = waterSaved ? waterSaved.previousValue : waterPrev
  const waterCurrValue = waterSaved ? waterSaved.currentValue : waterCurr

  const elecUsage = calcUsage(elecPrevValue, elecCurrValue)
  const waterUsage = calcUsage(waterPrevValue, waterCurrValue)

  const finalElec = readingFor('Electricity')
  const finalWater = readingFor('Water')
  const finalElecUsage = calcUsage(finalElec?.previousValue, finalElec?.currentValue)
  const finalWaterUsage = calcUsage(finalWater?.previousValue, finalWater?.currentValue)

  function handleSaveReadings(event) {
    event.preventDefault()
    onSavePeriodReadings({
      period: readingPeriod,
      electricity: elecSaved ? null : { previousValue: Number(elecOpen ?? elecPrev), currentValue: Number(elecCurr) },
      water: waterSaved ? null : { previousValue: Number(waterOpen ?? waterPrev), currentValue: Number(waterCurr) },
    })
  }

  return (
    <div className="ee-card">
      <div className="ee-card__head">
        <div>
          <h3>1. Bàn giao phòng và chốt chỉ số điện nước</h3>
          <p>Xác nhận ngày trả phòng thực tế và ghi chỉ số điện nước kỳ cuối.</p>
        </div>
        {!pendingMoveOut && <span className="ee-status ee-status--active">Đã xác nhận bàn giao</span>}
      </div>

      <div className="ee-form-2">
        <label>
          Ngày bàn giao phòng
          <input
            type="date"
            min={contract.startDate}
            max={maxDate}
            value={handoverOn}
            disabled={!pendingMoveOut || busy}
            onChange={e => onHandoverOnChange(e.target.value)}
          />
          <small>
            Tiền phòng tạm tính ({prorated.days}/{prorated.totalDays} ngày): <strong className="ee-num">{formatMoney(prorated.amount)}</strong>
          </small>
        </label>
        <label>
          Kỳ hóa đơn cuối
          <input type="text" readOnly value={`Tháng ${period.month}/${period.year}`} />
          <small>Sau khi bàn giao, phòng có thể tạo hợp đồng mới từ ngày kế tiếp.</small>
        </label>
      </div>

      {missingRates.length > 0 && (
        <div className="ee-section">
          <div className="ee-alert ee-alert--warn ee-alert--stack ee-alert--compact">
            <strong>Thiếu đơn giá áp dụng từ ngày {periodStart}</strong>
            {missingRates.map(type => (
              <form key={type} className="ee-rate-row" onSubmit={e => onSaveMissingRate(e, type)}>
                <label>
                  Đơn giá {type === 'Electricity' ? 'điện' : 'nước'} (₫)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={rateInputs[type].price}
                    onChange={e => onRateInputChange(type, 'price', e.target.value)}
                  />
                </label>
                <label>
                  Đơn vị tính
                  <input
                    maxLength="50"
                    required
                    placeholder={type === 'Electricity' ? 'kWh' : 'm³'}
                    value={rateInputs[type].unit}
                    onChange={e => onRateInputChange(type, 'unit', e.target.value)}
                  />
                </label>
                <button type="submit" className="contract-button contract-button--secondary" disabled={busy}>
                  Lưu đơn giá
                </button>
              </form>
            ))}
          </div>
        </div>
      )}

      {rateError && (
        <div className="ee-alert ee-alert--danger ee-alert--spaced">
          <span>Không tải được đơn giá: {rateError}</span>
          <button type="button" className="contract-button contract-button--ghost" onClick={onRefresh}>Thử lại</button>
        </div>
      )}

      <div className="ee-section">
        <div className="ee-section__head">
          <div>
            <h4 className="ee-section__title">
              Chỉ số điện nước — Tháng {needReadingEntry ? `${readingPeriod.month}/${readingPeriod.year}` : `${period.month}/${period.year}`}
            </h4>
            <p className="ee-section__sub">
              {needReadingEntry
                ? 'Nhập chỉ số chốt tại thời điểm bàn giao phòng để hệ thống tính hóa đơn kỳ cuối.'
                : 'Đã ghi nhận đầy đủ chỉ số điện và nước cho kỳ bàn giao.'}
            </p>
          </div>
          {!needReadingEntry && <span className="ee-invoice__tag ee-invoice__tag--ok">Đã chốt đủ</span>}
        </div>

        {previousBlocked && prerequisites?.value?.missingPeriods?.length > 0 && (
          <div className="ee-alert ee-alert--warn">
            <span>
              <strong>Còn thiếu chỉ số tháng trước:</strong>{' '}
              {prerequisites.value.missingPeriods.map(row => `Tháng ${row.month}/${row.year}`).join(', ')}.
              Vui lòng lưu lần lượt từ kỳ cũ nhất bên dưới.
            </span>
            <button type="button" className="contract-button contract-button--ghost" onClick={onRefresh}>Kiểm tra lại</button>
          </div>
        )}

        {needReadingEntry ? (
          <form onSubmit={handleSaveReadings} className="ee-meter-wrap">
            <table className="ee-meter-table">
              <thead>
                <tr>
                  <th>Dịch vụ</th>
                  <th>Chỉ số đầu</th>
                  <th>Chỉ số cuối</th>
                  <th className="is-num">Tiêu thụ</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <div className="ee-meter-service">
                      <strong>Điện</strong>
                      <span>{elecSaved ? 'Đã lưu' : 'Đơn vị kWh'}</span>
                    </div>
                  </td>
                  <td>
                    <input
                      type="number"
                      aria-label="Chỉ số đầu điện"
                      min="0"
                      step="0.01"
                      required
                      readOnly={Boolean(elecSaved) || elecOpen != null}
                      value={elecPrevValue}
                      onChange={e => setElecPrev(e.target.value)}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      aria-label="Chỉ số cuối điện"
                      min={elecOpen ?? (elecPrev || '0')}
                      step="0.01"
                      required
                      readOnly={Boolean(elecSaved)}
                      value={elecCurrValue}
                      onChange={e => setElecCurr(e.target.value)}
                    />
                  </td>
                  <td className="is-num">
                    <span className="ee-meter-usage">
                      {elecUsage != null ? `${elecUsage} kWh` : '—'}
                    </span>
                  </td>
                </tr>
                <tr>
                  <td>
                    <div className="ee-meter-service">
                      <strong>Nước</strong>
                      <span>{waterSaved ? 'Đã lưu' : 'Đơn vị m³'}</span>
                    </div>
                  </td>
                  <td>
                    <input
                      type="number"
                      aria-label="Chỉ số đầu nước"
                      min="0"
                      step="0.01"
                      required
                      readOnly={Boolean(waterSaved) || waterOpen != null}
                      value={waterPrevValue}
                      onChange={e => setWaterPrev(e.target.value)}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      aria-label="Chỉ số cuối nước"
                      min={waterOpen ?? (waterPrev || '0')}
                      step="0.01"
                      required
                      readOnly={Boolean(waterSaved)}
                      value={waterCurrValue}
                      onChange={e => setWaterCurr(e.target.value)}
                    />
                  </td>
                  <td className="is-num">
                    <span className="ee-meter-usage">
                      {waterUsage != null ? `${waterUsage} m³` : '—'}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
            <div className="ee-meter-foot">
              <span className="ee-meter-foot__hint">
                Chỉ số cuối phải lớn hơn hoặc bằng chỉ số đầu kỳ.
              </span>
              <button type="submit" className="contract-button contract-button--secondary" disabled={busy || entryBlocked}>
                {busy ? 'Đang lưu…' : `Lưu chỉ số tháng ${readingPeriod.month}/${readingPeriod.year}`}
              </button>
            </div>
          </form>
        ) : (
          <div className="ee-meter-wrap">
            <table className="ee-meter-table">
              <thead>
                <tr>
                  <th>Dịch vụ</th>
                  <th className="is-num">Chỉ số đầu</th>
                  <th className="is-num">Chỉ số cuối</th>
                  <th className="is-num">Tiêu thụ</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <div className="ee-meter-service">
                      <strong>Điện</strong>
                      <span>Đơn vị kWh</span>
                    </div>
                  </td>
                  <td className="is-num">{finalElec?.previousValue ?? '—'}</td>
                  <td className="is-num">{finalElec?.currentValue ?? '—'}</td>
                  <td className="is-num">
                    <span className="ee-meter-usage">
                      {finalElecUsage != null ? `${finalElecUsage} kWh` : '—'}
                    </span>
                  </td>
                </tr>
                <tr>
                  <td>
                    <div className="ee-meter-service">
                      <strong>Nước</strong>
                      <span>Đơn vị m³</span>
                    </div>
                  </td>
                  <td className="is-num">{finalWater?.previousValue ?? '—'}</td>
                  <td className="is-num">{finalWater?.currentValue ?? '—'}</td>
                  <td className="is-num">
                    <span className="ee-meter-usage">
                      {finalWaterUsage != null ? `${finalWaterUsage} m³` : '—'}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="ee-actions-bar">
        {navigate && missingRates.length > 0 ? (
          <button
            type="button"
            className="contract-button contract-button--ghost"
            onClick={() => navigate(`landlord/utilities/${propertyId}/inputs/${contract.roomId}`)}
          >
            Mở trang cấu hình giá
          </button>
        ) : <span />}
        {pendingMoveOut ? (
          <button
            type="button"
            className="contract-button contract-button--primary"
            disabled={busy || !finalReady || missingRates.length > 0}
            onClick={onConfirmHandover}
          >
            Xác nhận bàn giao phòng
          </button>
        ) : (
          <button
            type="button"
            className="contract-button contract-button--primary"
            disabled={busy || !finalReady}
            onClick={onNextStep}
          >
            Tiếp tục sang Hóa đơn cuối
          </button>
        )}
      </div>
    </div>
  )
}
