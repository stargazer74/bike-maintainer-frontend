import { formatNumber } from '@angular/common';
import { CustomSpecificationRequest, CustomSpecificationResponse } from '../../../../api-client';
import { TranslatableText } from '../../../../i18n/translatable-text';
import { customValueError } from '../measurement-draft';

/** Most active own target values per vehicle (the backend answers 409 `CUSTOM_SPECIFICATION_LIMIT` beyond). */
export const MAX_ACTIVE_CUSTOM = 50;
export const MAX_NAME_LENGTH = 100;
export const MAX_UNIT_LENGTH = 20;

/** An own target value while it is being created or edited. */
export interface CustomSpecificationDraft {
  readonly name: string;
  readonly unit: string;
  readonly min: number | null;
  readonly max: number | null;
  readonly taskId: number | null;
}

/** Translation keys of the problems per field; a missing key means the field is fine. */
export type CustomSpecificationErrors = Partial<Record<keyof CustomSpecificationDraft, string>>;

export function emptyCustomDraft(): CustomSpecificationDraft {
  return { name: '', unit: '', min: null, max: null, taskId: null };
}

export function toCustomDraft(
  specification: CustomSpecificationResponse,
): CustomSpecificationDraft {
  return {
    name: specification.name,
    unit: specification.unit,
    min: specification.min ?? null,
    max: specification.max ?? null,
    taskId: specification.taskId ?? null,
  };
}

export function toCustomRequest(draft: CustomSpecificationDraft): CustomSpecificationRequest {
  return {
    name: draft.name.trim(),
    unit: draft.unit.trim(),
    min: draft.min ?? undefined,
    max: draft.max ?? undefined,
    taskId: draft.taskId ?? undefined,
  };
}

/**
 * Problems of the draft. `takenNames` are the names of the other active target values; the backend ignores
 * case, so does this check. An archived name is fine: saving restores that target value.
 */
export function customSpecificationErrors(
  draft: CustomSpecificationDraft,
  takenNames: readonly string[],
): CustomSpecificationErrors {
  const errors: CustomSpecificationErrors = {};
  const name = draft.name.trim();
  if (!name) {
    errors.name = 'customSpecification.errors.nameRequired';
  } else if (name.length > MAX_NAME_LENGTH) {
    errors.name = 'customSpecification.errors.nameLength';
  } else if (takenNames.some((taken) => taken.toLowerCase() === name.toLowerCase())) {
    errors.name = 'customSpecification.errors.nameTaken';
  }
  const unit = draft.unit.trim();
  if (!unit) {
    errors.unit = 'customSpecification.errors.unitRequired';
  } else if (unit.length > MAX_UNIT_LENGTH) {
    errors.unit = 'customSpecification.errors.unitLength';
  }
  const min = customValueError(draft.min);
  const max = customValueError(draft.max);
  if (min) {
    errors.min = min;
  }
  if (max) {
    errors.max = max;
  }
  if (draft.min === null && draft.max === null) {
    // Like the API: at least one limit (only a minimum means "at least", only a maximum "at most").
    errors.min = 'customSpecification.errors.limitRequired';
  } else if (!min && !max && draft.min !== null && draft.max !== null && draft.min > draft.max) {
    errors.min = 'specification.errors.minAboveMax';
  }
  return errors;
}

/** The limits as text, e.g. "Soll 0,6–0,7 mm", "min. 1.100 U/min" or "ohne Grenzwert". */
export function targetText(
  specification: Pick<CustomSpecificationResponse, 'min' | 'max' | 'unit'>,
  locale: string,
): TranslatableText {
  const format = (value: number) => formatNumber(value, locale, '1.0-3');
  const { min, max, unit } = specification;
  const hasMin = min !== undefined && min !== null;
  const hasMax = max !== undefined && max !== null;
  if (hasMin && hasMax) {
    return {
      key: 'customSpecification.targetRange',
      params: { min: format(min), max: format(max), unit },
    };
  }
  if (hasMin) {
    return { key: 'customSpecification.targetMin', params: { value: format(min), unit } };
  }
  if (hasMax) {
    return { key: 'customSpecification.targetMax', params: { value: format(max), unit } };
  }
  // The backend never stores a target value without a limit; kept as a fallback for unexpected data only.
  return { key: 'customSpecification.noTarget', params: { unit } };
}
