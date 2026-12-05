import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { TranslocoPipe } from '@jsverse/transloco';
import { Observable } from 'rxjs';
import {
  CustomSpecificationResponse,
  MaintenanceTaskResponse,
  MeasurementsService,
} from '../../../../api-client';
import { LanguageService } from '../../../../i18n/language';
import { confirmAction } from '../../../../shared/confirm-dialog/confirm-dialog';
import {
  CustomSpecificationDraft,
  customSpecificationErrors,
  emptyCustomDraft,
  MAX_ACTIVE_CUSTOM,
  MAX_NAME_LENGTH,
  MAX_UNIT_LENGTH,
  targetText,
  toCustomDraft,
  toCustomRequest,
} from './custom-specification-form';

/** What is being edited: a stored target value (its id) or a new one. */
type Editing = number | 'new' | null;

/**
 * The own target values of a vehicle (Epic backend#192): anything the workshop manual specifies beyond the fixed
 * fields, e.g. a spark plug gap. Every change is saved at once; `changed` tells the parent to reload what depends
 * on them. Deleting one with measurements archives it, so the history keeps its values.
 */
@Component({
  selector: 'app-custom-specification-list',
  imports: [
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    NgTemplateOutlet,
    TranslocoPipe,
  ],
  templateUrl: './custom-specification-list.html',
  styleUrl: './custom-specification-list.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomSpecificationList {
  private readonly measurementsService = inject(MeasurementsService);
  private readonly dialog = inject(MatDialog);
  private readonly language = inject(LanguageService);

  readonly vehicleId = input.required<number>();
  /** Tasks of the vehicle, to suggest a target value when one of them is recorded. */
  readonly tasks = input<readonly MaintenanceTaskResponse[]>([]);
  readonly changed = output<void>();

  protected readonly maxNameLength = MAX_NAME_LENGTH;
  protected readonly maxUnitLength = MAX_UNIT_LENGTH;

  protected readonly list = rxResource({
    params: () => this.vehicleId(),
    stream: ({ params }) => this.measurementsService.listCustomSpecifications(params, true),
  });

  protected readonly active = computed(() =>
    (this.list.value() ?? []).filter((specification) => !specification.archived),
  );
  protected readonly archived = computed(() =>
    (this.list.value() ?? []).filter((specification) => specification.archived),
  );
  protected readonly atLimit = computed(() => this.active().length >= MAX_ACTIVE_CUSTOM);

  protected readonly editing = signal<Editing>(null);
  protected readonly draft = signal<CustomSpecificationDraft>(emptyCustomDraft());
  protected readonly showErrors = signal(false);
  protected readonly errors = computed(() => {
    const editing = this.editing();
    const taken = this.active()
      .filter((specification) => specification.id !== editing)
      .map((specification) => specification.name);
    return customSpecificationErrors(this.draft(), taken);
  });

  protected readonly busy = signal(false);
  protected readonly errorKey = signal<string | null>(null);
  /** A notice after a change, e.g. that a deleted target value was archived. */
  protected readonly notice = signal<{ key: string; name: string } | null>(null);
  protected readonly showArchived = signal(false);

  /** Active tasks to choose from, plus an inactive one the edited target value still points to. */
  protected readonly taskOptions = computed(() => {
    const current = this.draft().taskId;
    return this.tasks().filter((task) => task.active !== false || task.id === current);
  });

  private readonly taskNames = computed(
    () => new Map(this.tasks().map((task) => [task.id, task.name])),
  );

  protected taskName(taskId: number | undefined): string | undefined {
    return taskId === undefined || taskId === null ? undefined : this.taskNames().get(taskId);
  }

  protected target(specification: CustomSpecificationResponse) {
    return targetText(specification, this.language.locale());
  }

  protected startNew(): void {
    this.startEditing('new', emptyCustomDraft());
  }

  protected startEdit(specification: CustomSpecificationResponse): void {
    this.startEditing(specification.id, toCustomDraft(specification));
  }

  protected cancelEdit(): void {
    this.editing.set(null);
    this.errorKey.set(null);
  }

  protected change(changes: Partial<CustomSpecificationDraft>): void {
    this.draft.update((draft) => ({ ...draft, ...changes }));
  }

  /** Empty number inputs and selects give `null`, `''` or `undefined`; all mean "no value". */
  protected toNumber(value: unknown): number | null {
    if (typeof value === 'string' && value !== '') {
      value = Number(value);
    }
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  protected save(): void {
    const editing = this.editing();
    if (editing === null || this.busy()) {
      return;
    }
    if (Object.keys(this.errors()).length) {
      this.showErrors.set(true);
      return;
    }
    const request = toCustomRequest(this.draft());
    const vehicleId = this.vehicleId();
    if (editing === 'new') {
      this.run(
        this.measurementsService.createCustomSpecification(vehicleId, request, 'response'),
        (response) => {
          // 200 instead of 201: an archived target value of that name came back with its history.
          if (response.status === 200) {
            this.notice.set({ key: 'customSpecification.restoredByName', name: request.name });
          }
          this.editing.set(null);
        },
      );
    } else {
      this.run(
        this.measurementsService.updateCustomSpecification(vehicleId, editing, request),
        () => this.editing.set(null),
      );
    }
  }

  protected deleteSpecification(specification: CustomSpecificationResponse): void {
    if (this.busy()) {
      return;
    }
    confirmAction(this.dialog, {
      title: 'customSpecification.deleteTitle',
      message: 'customSpecification.deleteMessage',
      params: { name: specification.name },
      confirm: 'common.delete',
    }).subscribe((confirmed) => {
      if (!confirmed) {
        return;
      }
      this.run(
        this.measurementsService.deleteCustomSpecification(
          this.vehicleId(),
          specification.id,
          'response',
        ),
        (response) => {
          // 200: it has measurements and was archived instead.
          if (response.status === 200) {
            this.notice.set({
              key: 'customSpecification.archivedNotice',
              name: specification.name,
            });
          }
        },
      );
    });
  }

  /** Moves a target value one place up (`-1`) or down (`1`); the order is that of worksheet and log form. */
  protected move(specification: CustomSpecificationResponse, offset: -1 | 1): void {
    const ids = this.active().map((entry) => entry.id);
    const from = ids.indexOf(specification.id);
    const to = from + offset;
    if (from < 0 || to < 0 || to >= ids.length || this.busy()) {
      return;
    }
    [ids[from], ids[to]] = [ids[to], ids[from]];
    this.run(this.measurementsService.reorderCustomSpecifications(this.vehicleId(), { ids }));
  }

  protected restore(specification: CustomSpecificationResponse): void {
    if (this.busy()) {
      return;
    }
    this.run(
      this.measurementsService.restoreCustomSpecification(this.vehicleId(), specification.id),
    );
  }

  protected toggleArchived(): void {
    this.showArchived.update((shown) => !shown);
  }

  private startEditing(editing: Editing, draft: CustomSpecificationDraft): void {
    this.editing.set(editing);
    this.draft.set(draft);
    this.showErrors.set(false);
    this.errorKey.set(null);
    this.notice.set(null);
  }

  /** Sends a change, then reloads the list and tells the parent; maps the backend's refusals to texts. */
  private run<T>(request$: Observable<T>, done?: (result: T) => void): void {
    this.busy.set(true);
    this.errorKey.set(null);
    this.notice.set(null);
    request$.subscribe({
      next: (result) => {
        this.busy.set(false);
        done?.(result);
        this.list.reload();
        this.changed.emit();
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.errorKey.set(errorKey(error));
        // The list may be stale, e.g. changed in another tab.
        this.list.reload();
      },
    });
  }
}

function errorKey(error: unknown): string {
  if (error instanceof HttpErrorResponse && error.status === 409) {
    return error.error?.code === 'CUSTOM_SPECIFICATION_LIMIT'
      ? 'customSpecification.errors.limit'
      : 'customSpecification.errors.nameTaken';
  }
  return 'customSpecification.errors.save';
}
