import { Checkbox } from 'antd'
import { ShieldCheck } from 'lucide-react'
import { Controller, useFormContext, useWatch } from 'react-hook-form'
import { FieldError, RequiredMark } from './listing-form-primitives'
import {
  LISTING_SAFETY_COMMITMENTS,
  SMALL_PARTS_MIN_AGE,
  SMALL_PARTS_QUESTION,
  type ListingFormValues,
} from '../toy-listing-schema'

/**
 * UC05: người đăng tự cam kết đồ chơi an toàn trước khi gửi tin đi duyệt. Mỗi lần lưu đều phải
 * tick lại, vì tin quay về Chờ duyệt.
 */
export function ListingSafetySection() {
  const {
    control,
    formState: { errors },
  } = useFormContext<ListingFormValues>()
  const safety = useWatch({ control, name: 'safety' })
  const checkedCount = LISTING_SAFETY_COMMITMENTS.filter(({ key }) => safety?.[key]).length
  const errorMessage = errors.safety?.message

  return (
    <section className="tf-card tf-card--side">
      <fieldset className="safety-checklist" aria-describedby={errorMessage ? 'safety-error' : undefined}>
        <legend className="tf-section-title tf-section-title--sm">
          <span className="tf-section-title__icon">
            <ShieldCheck aria-hidden />
          </span>
          Cam kết an toàn ({checkedCount}/{LISTING_SAFETY_COMMITMENTS.length})
          <RequiredMark />
        </legend>
        <p className="tf-card__subtitle">
          Bạn chịu trách nhiệm về đồ chơi mình đăng. Hệ thống lưu lại thời điểm bạn cam kết.
        </p>

        <Controller
          control={control}
          name="safety"
          render={({ field }) => (
            <ul className="safety-list">
              {LISTING_SAFETY_COMMITMENTS.map((item, index) => (
                <li key={item.key} className="safety-item">
                  <Checkbox
                    // Lỗi từ máy chủ đưa focus về mục đầu tiên
                    ref={index === 0 ? field.ref : undefined}
                    checked={field.value[item.key]}
                    onChange={(event) => field.onChange({ ...field.value, [item.key]: event.target.checked })}
                  >
                    <span className="safety-item__title">{item.title}</span>
                    <span className="safety-item__hint">{item.hint}</span>
                  </Checkbox>
                </li>
              ))}
            </ul>
          )}
        />
        <FieldError id="safety-error" message={errorMessage} />
      </fieldset>

      <SmallPartsQuestion />
    </section>
  )
}

/**
 * GB-45: câu hỏi có/không bắt buộc. "Có" thì độ tuổi phù hợp phải từ 3 tuổi trở lên; lỗi hiện ở ô độ tuổi.
 */
function SmallPartsQuestion() {
  const {
    control,
    getValues,
    trigger,
    formState: { errors },
  } = useFormContext<ListingFormValues>()
  const errorMessage = errors.hasSmallParts?.message

  return (
    <fieldset
      className="safety-question"
      aria-invalid={!!errorMessage}
      aria-describedby={errorMessage ? 'hasSmallParts-error' : 'hasSmallParts-hint'}
    >
      <legend className="tf-label">
        {SMALL_PARTS_QUESTION}
        <RequiredMark />
      </legend>
      <p id="hasSmallParts-hint" className="tf-caption">
        Có thì độ tuổi phù hợp phải từ {SMALL_PARTS_MIN_AGE} tuổi trở lên (từ nhóm 3 - 6 tuổi).
      </p>
      <Controller
        control={control}
        name="hasSmallParts"
        render={({ field }) => (
          <div className="safety-question__options">
            {[
              { value: true, label: 'Có' },
              { value: false, label: 'Không' },
            ].map((option, index) => (
              <label key={option.label} className="safety-question__option">
                <input
                  ref={index === 0 ? field.ref : undefined}
                  type="radio"
                  name="hasSmallParts"
                  checked={field.value === option.value}
                  onChange={() => {
                    field.onChange(option.value)
                    // Lỗi độ tuổi cũ (vd. từ lần lưu trước) phải mất ngay khi đổi câu trả lời
                    if (getValues('minAge') !== undefined) void trigger('minAge')
                  }}
                  onBlur={field.onBlur}
                />
                {option.label}
              </label>
            ))}
          </div>
        )}
      />
      <FieldError id="hasSmallParts-error" message={errorMessage} />
    </fieldset>
  )
}
