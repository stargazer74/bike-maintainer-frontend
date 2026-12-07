import { formatDate } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  input,
  signal,
  WritableSignal,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { filter, forkJoin, map, switchMap } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTabsModule } from '@angular/material/tabs';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import {
  Currency,
  MaintenanceLogRequest,
  MaintenanceLogResponse,
  MaintenanceLogsService,
  MaintenanceTaskRequest,
  MaintenanceTaskResponse,
  MaintenanceTasksService,
  MeasurementsService,
  VehicleExportService,
  VehicleRequest,
  VehicleResponse,
  VehiclesService,
  VehicleSpecifications,
  WorksheetsService,
  ApplyTemplateResponse,
  VehicleTemplatesService,
} from '../../api-client';
import { AuthStore } from '../../auth/auth-store';
import { LanguageService } from '../../i18n/language';
import { LocalCurrencyPipe, LocalDatePipe, LocalNumberPipe } from '../../i18n/localized-pipes';
import { confirmAction, showInfo } from '../../shared/confirm-dialog/confirm-dialog';
import { saveFile } from '../../shared/download';
import { ChecklistDialog, ChecklistDialogData } from './checklist-dialog/checklist-dialog';
import { WorksheetDialog, WorksheetDialogData } from './worksheet-dialog/worksheet-dialog';
import { templateSearchParams } from './template-dialog/template-search';
import { TemplateDialog, TemplateDialogData } from './template-dialog/template-dialog';
import { CostTile } from './cost-tile/cost-tile';
import { ReportDialog, ReportDialogData } from './report-dialog/report-dialog';
import { MaterialEditor } from './material-editor/material-editor';
import {
  amountError,
  draftTotalCents,
  emptyMaterial,
  MaterialDraft,
  materialDraftError,
  toMaterialRequests,
} from './material-editor/material-draft';
import { NewTaskEditor } from './new-task-editor/new-task-editor';
import {
  fromResponse,
  hasMeasurements,
  MeasurementDrafts,
  measurementsError,
  NO_MEASUREMENTS,
  toMeasurementsRequest,
} from './measurements/measurement-draft';
import { MeasurementEditor } from './measurements/measurement-editor/measurement-editor';
import { MeasurementView, outOfRangeCount } from './measurements/measurement-view/measurement-view';
import {
  SpecificationDialog,
  SpecificationDialogData,
} from './measurements/specification-dialog/specification-dialog';
import { draftError, NewTaskDraft, toNewTaskRequests } from './new-task-editor/new-task-draft';
import { vehicleIcon, vehicleSubtitle } from '../../shared/vehicle-format';
import {
  DELETE_VEHICLE,
  VehicleFormDialog,
  VehicleFormDialogData,
  VehicleFormDialogResult,
} from '../../shared/vehicle-form-dialog/vehicle-form-dialog';
import {
  DELETED_VEHICLE_STATE,
  OFFER_TEMPLATE_STATE,
  VehicleListRefresh,
} from '../../shared/vehicle-list-refresh';
import { openDeleteVehicleDialog } from './delete-vehicle-dialog/delete-vehicle-dialog';
import { computeTaskStatus } from './maintenance-status';
import { describeTaskInterval } from './task-interval';
import { resolveTaskIcon } from './task-icon';

@Component({
  selector: 'app-vehicle-detail',
  imports: [
    LocalCurrencyPipe,
    LocalDatePipe,
    LocalNumberPipe,
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatProgressSpinnerModule,
    MatTabsModule,
    CostTile,
    MaterialEditor,
    MeasurementEditor,
    MeasurementView,
    NewTaskEditor,
    TranslocoPipe,
  ],
  templateUrl: './vehicle-detail.html',
  styleUrl: './vehicle-detail.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VehicleDetail {
  readonly id = input.required<string>();

  private readonly vehiclesService = inject(VehiclesService);
  private readonly tasksService = inject(MaintenanceTasksService);
  private readonly logsService = inject(MaintenanceLogsService);
  private readonly measurementsService = inject(MeasurementsService);
  private readonly worksheetsService = inject(WorksheetsService);
  private readonly vehicleExportService = inject(VehicleExportService);
  private readonly dialog = inject(MatDialog);
  private readonly transloco = inject(TranslocoService);
  private readonly authStore = inject(AuthStore);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly vehicleListRefresh = inject(VehicleListRefresh);
  private readonly templatesService = inject(VehicleTemplatesService);
  protected readonly language = inject(LanguageService);
  /** Trial and subscription over: everything stays visible, but nothing can be recorded or changed. */
  protected readonly readOnly = this.authStore.isReadOnly;

  protected readonly vehicleIcon = vehicleIcon;
  protected readonly vehicleSubtitle = vehicleSubtitle;
  protected readonly resolveTaskIcon = resolveTaskIcon;
  protected readonly describeTaskInterval = describeTaskInterval;

  protected readonly data = rxResource({
    params: () => ({ id: Number(this.id()) }),
    stream: ({ params }) =>
      forkJoin({
        vehicle: this.vehiclesService.getVehicle(params.id),
        tasks: this.tasksService.listMaintenanceTasks(params.id),
        logs: this.logsService.listMaintenanceLogs(params.id),
        costSummary: this.logsService.getCostSummary(params.id),
      }),
  });

  /**
   * What the measurement entry needs: the templates of the vehicle type, the target values and the last
   * measurements. Loaded separately, so the page still works if it fails.
   */
  protected readonly measurementContext = rxResource({
    params: () => ({ id: Number(this.id()) }),
    stream: ({ params }) =>
      forkJoin({
        templates: this.worksheetsService
          .listWorksheetTemplates(params.id)
          .pipe(map((templates) => templates.map(({ template }) => template))),
        specification: this.measurementsService.getVehicleSpecifications(params.id),
        latest: this.measurementsService.getLatestMeasurements(params.id),
        // Archived ones too: an edited log may have values for them.
        customSpecifications: this.measurementsService.listCustomSpecifications(params.id, true),
      }),
  });

  protected readonly outOfRangeCount = outOfRangeCount;

  /** Result of the last template application, shown above the task list (translation params). */
  protected readonly templateResult = signal<ApplyTemplateResponse | null>(null);

  protected readonly taskCards = computed(() => {
    const result = this.data.value();
    if (!result) {
      return [];
    }
    const locale = this.language.locale();
    return result.tasks
      .filter((task) => task.active !== false)
      .map((task) => ({
        task,
        icon: resolveTaskIcon(task.name),
        status: computeTaskStatus(task, locale),
      }));
  });

  protected readonly logCards = computed(() => {
    const result = this.data.value();
    if (!result) {
      return [];
    }
    // Passing the language signal makes this recompute on a language switch.
    const lang = this.language.lang();
    const unnamed = this.transloco.translate('task.unnamed', {}, lang);
    const unknown = this.transloco.translate('task.unknown', {}, lang);
    const taskNames = new Map(result.tasks.map((task) => [task.id, task.name ?? unnamed]));
    return [...result.logs]
      .sort((a, b) => (b.performedAt ?? '').localeCompare(a.performedAt ?? ''))
      .map((log) => ({
        log,
        taskNames: (log.performedTaskIds ?? []).map((id) => taskNames.get(id) ?? unknown),
      }));
  });

  /** Logs whose cost details are expanded in the history. */
  protected readonly expandedLogIds = signal<ReadonlySet<number>>(new Set());
  /** Logs whose measurements are expanded in the history. */
  protected readonly expandedMeasurementIds = signal<ReadonlySet<number>>(new Set());

  protected toggleLogCosts(logId: number | undefined): void {
    toggle(this.expandedLogIds, logId);
  }

  protected toggleLogMeasurements(logId: number | undefined): void {
    toggle(this.expandedMeasurementIds, logId);
  }

  protected openSpecificationDialog(vehicleId: number, tasks: MaintenanceTaskResponse[]): void {
    const templates = this.measurementContext.value()?.templates;
    if (!templates) {
      return;
    }
    const dialogRef = this.dialog.open<
      SpecificationDialog,
      SpecificationDialogData,
      VehicleSpecifications
    >(SpecificationDialog, {
      autoFocus: 'first-tabbable',
      data: { vehicleId, templates, tasks },
    });
    // Own target values are saved at once, so they count even if the dialog is cancelled.
    const customChanged = dialogRef.componentInstance.customChanged;
    dialogRef.afterClosed().subscribe((saved) => {
      if (saved || customChanged()) {
        // The history shows measured values checked against the new target values.
        this.measurementContext.reload();
        this.data.reload();
      }
    });
  }

  protected readonly selectedTabIndex = signal(0);

  /** Log whose single report is being downloaded; one at a time. */
  protected readonly downloadingLogId = signal<number | null>(null);
  protected readonly reportErrorKey = signal<string | null>(null);

  protected openChecklistDialog(vehicleId: number, tasks: MaintenanceTaskResponse[]): void {
    this.dialog.open<ChecklistDialog, ChecklistDialogData>(ChecklistDialog, {
      autoFocus: 'first-tabbable',
      data: { vehicleId, tasks },
    });
  }

  /** Opens the template dialog for the maintenance plan; afterwards confirms the result and reloads the tasks. */
  protected openTemplateDialog(vehicle: VehicleResponse, tasks: MaintenanceTaskResponse[]): void {
    this.dialog
      .open<TemplateDialog, TemplateDialogData, ApplyTemplateResponse>(TemplateDialog, {
        autoFocus: 'first-tabbable',
        data: {
          vehicle,
          existingKeys: tasks.flatMap((task) => (task.templateKey ? [task.templateKey] : [])),
        },
      })
      .afterClosed()
      .subscribe((response) => {
        if (response) {
          this.templateResult.set(response);
          this.data.reload();
        }
      });
  }

  /** Searches for a template of the new vehicle and opens the dialog on a hit; a failing search is ignored. */
  private offerTemplate(vehicle: VehicleResponse, tasks: MaintenanceTaskResponse[]): void {
    const params = templateSearchParams(vehicle);
    if (!params) {
      return;
    }
    this.templatesService
      .searchVehicleTemplates(params.make, params.type, params.model, params.modelYear)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (hits) => {
          if (hits.length > 0) {
            this.openTemplateDialog(vehicle, tasks);
          }
        },
        error: () => undefined,
      });
  }

  /**
   * True once after the shell navigated here with `{ offerTemplate: true }` in the history state; the flag is
   * cleared, so a reload or going back does not offer again.
   */
  private consumeOfferTemplate(): boolean {
    const history = this.document.defaultView?.history;
    if (history?.state?.[OFFER_TEMPLATE_STATE] !== true) {
      return false;
    }
    history.replaceState({ ...history.state, [OFFER_TEMPLATE_STATE]: false }, '');
    return true;
  }

  protected openWorksheetDialog(vehicleId: number): void {
    this.dialog.open<WorksheetDialog, WorksheetDialogData>(WorksheetDialog, {
      autoFocus: 'first-tabbable',
      data: { vehicleId },
    });
  }

  protected openReportDialog(vehicleId: number): void {
    this.dialog.open<ReportDialog, ReportDialogData>(ReportDialog, {
      autoFocus: 'first-tabbable',
      data: { vehicleId, entries: this.logCards() },
    });
  }

  protected downloadEntryReport(vehicleId: number, logId: number): void {
    if (this.downloadingLogId() !== null) {
      return;
    }
    this.downloadingLogId.set(logId);
    this.reportErrorKey.set(null);
    // Leaving the page cancels the download.
    this.logsService
      .downloadMaintenanceReport(vehicleId, [logId], 'response')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.downloadingLogId.set(null);
          const fallback = this.transloco.translate(
            'report.fallbackFileName',
            {},
            this.language.lang(),
          );
          saveFile(response, fallback, this.document);
        },
        error: (error: unknown) => {
          this.downloadingLogId.set(null);
          this.reportErrorKey.set(
            error instanceof HttpErrorResponse && error.status === 400
              ? 'report.errors.invalid'
              : 'report.errors.unknown',
          );
        },
      });
  }

  protected readonly exporting = signal(false);
  protected readonly exportErrorKey = signal<string | null>(null);

  /** Downloads the vehicle with everything recorded for it as a file that can be imported again (Epic #82). */
  protected exportVehicle(vehicleId: number): void {
    if (this.exporting()) {
      return;
    }
    this.exporting.set(true);
    this.exportErrorKey.set(null);
    this.vehicleExportService
      .exportVehicle(vehicleId, 'response')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.exporting.set(false);
          const file = new Blob([JSON.stringify(response.body, null, 2)], {
            type: 'application/json',
          });
          const fallback = this.transloco.translate(
            'vehicleDetail.exportFallbackFileName',
            {},
            this.language.lang(),
          );
          saveFile(response.clone<Blob>({ body: file }), fallback, this.document);
        },
        error: () => {
          this.exporting.set(false);
          this.exportErrorKey.set('vehicleDetail.exportError');
        },
      });
  }

  /**
   * Deletes the vehicle with everything recorded for it after asking (frontend#95), also on a read-only account – it
   * may delete its data. Reached from the edit dialog only, so it is not right on the page. Afterwards the dashboard
   * confirms it; the name travels in the navigation state, not the URL.
   */
  private openDeleteVehicleDialog(
    vehicle: VehicleResponse,
    taskCount: number,
    logCount: number,
  ): void {
    const name = vehicle.name ?? '';
    openDeleteVehicleDialog(this.dialog, {
      vehicleId: vehicle.id!,
      name,
      taskCount,
      logCount,
      exportVehicle: () => this.exportVehicle(vehicle.id!),
      exporting: this.exporting,
      exportErrorKey: this.exportErrorKey,
    }).subscribe((deleted) => {
      if (!deleted) {
        return;
      }
      this.vehicleListRefresh.notify();
      void this.router.navigate(['/dashboard'], { state: { [DELETED_VEHICLE_STATE]: name } });
    });
  }

  /** Edit dialog, on a read-only account only showing the data; it is also the way to delete the vehicle. */
  protected openEditVehicleDialog(
    vehicle: VehicleResponse,
    taskCount: number,
    logCount: number,
  ): void {
    this.dialog
      .open<VehicleFormDialog, VehicleFormDialogData, VehicleFormDialogResult>(VehicleFormDialog, {
        autoFocus: 'first-tabbable',
        data: { vehicle, readOnly: this.readOnly() },
      })
      .afterClosed()
      .subscribe((result) => {
        if (result === DELETE_VEHICLE) {
          this.openDeleteVehicleDialog(vehicle, taskCount, logCount);
        } else if (result) {
          this.data.reload();
        }
      });
  }

  protected readonly editingMileage = signal(false);
  protected readonly mileageInput = signal(0);

  protected startEditMileage(vehicle: VehicleResponse): void {
    this.mileageInput.set(vehicle.currentMileage ?? 0);
    this.editingMileage.set(true);
  }

  protected cancelEditMileage(): void {
    this.editingMileage.set(false);
  }

  protected saveMileage(vehicle: VehicleResponse): void {
    if (vehicle.id === undefined || !vehicle.name || !vehicle.type) {
      return;
    }
    const request: VehicleRequest = {
      name: vehicle.name,
      type: vehicle.type,
      make: vehicle.make,
      model: vehicle.model,
      modelYear: vehicle.modelYear,
      firstRegistrationDate: vehicle.firstRegistrationDate,
      currentMileage: this.mileageInput(),
    };
    this.vehiclesService.updateVehicle(vehicle.id, request).subscribe(() => {
      this.editingMileage.set(false);
      this.data.reload();
    });
  }

  protected readonly logDate = signal(todayIso());
  protected readonly logMileage = signal(0);
  protected readonly logNotes = signal('');
  protected readonly logTaskIds = signal<ReadonlySet<number>>(new Set());
  /** Work that becomes new tasks when the log is saved. */
  protected readonly logNewTasks = signal<readonly NewTaskDraft[]>([]);
  protected readonly logShowNewTaskErrors = signal(false);
  protected readonly logMaterials = signal<readonly MaterialDraft[]>([]);
  protected readonly logLaborCost = signal<number | null>(null);
  protected readonly logShowCostErrors = signal(false);
  protected readonly logMeasurements = signal<MeasurementDrafts>(NO_MEASUREMENTS);
  protected readonly logShowMeasurementErrors = signal(false);
  protected readonly editingLogId = signal<number | null>(null);
  /** The tasks the edited log contained when editing started (backend#127: inactive ones stay visible). */
  private readonly editingLogTaskIds = signal<ReadonlySet<number>>(new Set());
  /**
   * Tasks to tick in the log form: the active ones, plus inactive ones the edited log contains, so they can be
   * unticked. Further work of the edited log is listed separately (`logFurtherWork`).
   */
  protected readonly logTaskOptions = computed(() => {
    const editingId = this.editingLogId();
    const contained = this.editingLogTaskIds();
    return (this.data.value()?.tasks ?? [])
      .filter((task) => task.active !== false || contained.has(task.id))
      .filter((task) => editingId === null || task.createdByLogId !== editingId)
      .map((task) => ({
        task,
        icon: resolveTaskIcon(task.name),
        inactive: task.active === false,
      }));
  });
  /**
   * Further work the edited log created (backend#127). Removing it from the log deletes the task on save, unless
   * another log contains it.
   */
  protected readonly logFurtherWork = computed(() => {
    const editingId = this.editingLogId();
    if (editingId === null) {
      return [];
    }
    const ids = this.logTaskIds();
    return (this.data.value()?.tasks ?? [])
      .filter((task) => task.createdByLogId === editingId)
      .map((task) => ({
        task,
        icon: resolveTaskIcon(task.name),
        removed: !ids.has(task.id),
      }));
  });
  /** Currency of the log being edited; a new log uses the one of the user. */
  private readonly editingCurrency = signal<Currency | null>(null);
  protected readonly logCurrency = computed(
    () => this.editingCurrency() ?? this.authStore.currentUser()?.currency ?? Currency.Eur,
  );
  /** The checked tasks (also inactive ones of an edited log) that materials can be assigned to. */
  protected readonly logCheckedTasks = computed(() => {
    const ids = this.logTaskIds();
    const unnamed = this.transloco.translate('task.unnamed', {}, this.language.lang());
    return (this.data.value()?.tasks ?? [])
      .filter((task) => ids.has(task.id))
      .map((task) => ({ id: task.id, name: task.name ?? unnamed }));
  });
  protected readonly logLaborCostError = computed(() => amountError(this.logLaborCost()));
  protected readonly logTotal = computed(() => {
    const cents = draftTotalCents(this.logMaterials(), this.logLaborCost());
    return cents === null ? null : cents / 100;
  });
  protected readonly savingLog = signal(false);
  /** Translation key of the error to show. */
  protected readonly logSubmitError = signal<string | null>(null);

  private readonly logMileageSeeded = signal(false);

  constructor() {
    effect(() => {
      const result = this.data.value();
      if (result && !this.logMileageSeeded()) {
        this.logMileageSeeded.set(true);
        this.logMileage.set(result.vehicle.currentMileage ?? 0);
      }
    });
    // Right after creating a vehicle (shell): offer the template dialog once, if there is a template for it.
    effect(() => {
      const result = this.data.value();
      if (result && !this.readOnly() && this.consumeOfferTemplate()) {
        this.offerTemplate(result.vehicle, result.tasks);
      }
    });
  }

  protected toggleLogTask(taskId: number | undefined): void {
    if (taskId === undefined) {
      return;
    }
    this.logTaskIds.update((ids) => {
      const next = new Set(ids);
      if (next.has(taskId)) {
        next.delete(taskId);
        this.logMaterials.update((drafts) =>
          drafts.map((draft) => (draft.taskId === taskId ? { ...draft, taskId: null } : draft)),
        );
      } else {
        next.add(taskId);
      }
      return next;
    });
  }

  protected startEditLog(log: MaintenanceLogResponse): void {
    this.editingLogId.set(log.id ?? null);
    this.logDate.set(log.performedAt ?? todayIso());
    this.logMileage.set(log.mileageAtPerformed ?? 0);
    this.logNotes.set(log.notes ?? '');
    this.logTaskIds.set(new Set(log.performedTaskIds ?? []));
    this.editingLogTaskIds.set(new Set(log.performedTaskIds ?? []));
    this.logNewTasks.set([]);
    this.logShowNewTaskErrors.set(false);
    this.logMaterials.set(
      (log.materials ?? []).map((material) => ({
        ...emptyMaterial(),
        name: material.name,
        partNumber: material.partNumber ?? '',
        quantity: material.quantity,
        unit: material.unit,
        price: material.price ?? null,
        taskId: material.taskId ?? null,
      })),
    );
    this.logLaborCost.set(log.laborCost ?? null);
    this.logShowCostErrors.set(false);
    this.logMeasurements.set(fromResponse(log.measurements));
    this.logShowMeasurementErrors.set(false);
    this.editingCurrency.set(log.currency);
    this.logSubmitError.set(null);
    this.selectedTabIndex.set(2);
  }

  protected cancelLogEdit(): void {
    this.resetLogForm();
  }

  protected submitLog(vehicle: VehicleResponse): void {
    if (this.savingLog() || vehicle.id === undefined || !this.logDate()) {
      return;
    }
    const newTasks = this.logNewTasks();
    if (newTasks.some((draft) => draftError(draft) !== null)) {
      this.logShowNewTaskErrors.set(true);
      this.logSubmitError.set('newTask.errors.fix');
      return;
    }
    if (
      this.logMaterials().some((draft) => materialDraftError(draft) !== null) ||
      this.logLaborCostError()
    ) {
      this.logShowCostErrors.set(true);
      this.logSubmitError.set('logForm.costsInvalid');
      return;
    }
    if (measurementsError(this.logMeasurements()) !== null) {
      this.logShowMeasurementErrors.set(true);
      this.logSubmitError.set('logForm.measurementsInvalid');
      return;
    }
    const materials = this.logMaterials();
    const logId = this.editingLogId();
    const measurements = this.logMeasurements();
    const request: MaintenanceLogRequest = {
      performedAt: this.logDate(),
      mileageAtPerformed: this.logMileage(),
      notes: this.logNotes().trim() || undefined,
      performedTaskIds: [...this.logTaskIds()],
      newTasks: newTasks.length ? toNewTaskRequests(newTasks) : undefined,
      materials: materials.length ? toMaterialRequests(materials) : undefined,
      laborCost: this.logLaborCost() ?? undefined,
      // When editing, always send the measurements, so removed templates are deleted.
      measurements:
        logId !== null || hasMeasurements(measurements)
          ? toMeasurementsRequest(measurements)
          : undefined,
    };
    const request$ =
      logId === null
        ? this.logsService.createMaintenanceLog(vehicle.id, request)
        : this.logsService.updateMaintenanceLog(vehicle.id, logId, request);

    this.savingLog.set(true);
    this.logSubmitError.set(null);
    request$.subscribe({
      next: () => {
        this.savingLog.set(false);
        this.resetLogForm();
        this.data.reload();
        this.measurementContext.reload();
      },
      error: () => {
        this.savingLog.set(false);
        this.logSubmitError.set('logForm.saveError');
      },
    });
  }

  protected deleteLog(vehicle: VehicleResponse, log: MaintenanceLogResponse): void {
    if (vehicle.id === undefined || log.id === undefined) {
      return;
    }
    const vehicleId = vehicle.id;
    const logId = log.id;
    const date = formatIsoDate(log.performedAt, this.language.locale());
    const work = this.furtherWorkDeletedWith(logId);
    confirmAction(this.dialog, {
      title: 'logForm.deleteTitle',
      message: work.length ? 'logForm.confirmDeleteWithWork' : 'logForm.confirmDelete',
      params: { date, work: work.join(', ') },
      confirm: 'common.delete',
    })
      .pipe(
        filter(Boolean),
        switchMap(() => this.logsService.deleteMaintenanceLog(vehicleId, logId)),
      )
      .subscribe(() => {
        if (this.editingLogId() === logId) {
          this.resetLogForm();
        }
        this.data.reload();
        this.measurementContext.reload();
      });
  }

  /** Names of the further work that is deleted together with the log: created by it and in no other log. */
  private furtherWorkDeletedWith(logId: number): string[] {
    const result = this.data.value();
    if (!result) {
      return [];
    }
    const unnamed = this.transloco.translate('task.unnamed', {}, this.language.lang());
    const inOtherLogs = new Set(
      result.logs
        .filter((other) => other.id !== logId)
        .flatMap((other) => other.performedTaskIds ?? []),
    );
    return result.tasks
      .filter((task) => task.createdByLogId === logId && !inOtherLogs.has(task.id))
      .map((task) => task.name ?? unnamed);
  }

  private resetLogForm(): void {
    this.editingLogId.set(null);
    this.editingLogTaskIds.set(new Set());
    this.logDate.set(todayIso());
    this.logMileage.set(this.data.value()?.vehicle.currentMileage ?? 0);
    this.logNotes.set('');
    this.logTaskIds.set(new Set());
    this.logNewTasks.set([]);
    this.logShowNewTaskErrors.set(false);
    this.logMaterials.set([]);
    this.logLaborCost.set(null);
    this.logShowCostErrors.set(false);
    this.logMeasurements.set(NO_MEASUREMENTS);
    this.logShowMeasurementErrors.set(false);
    this.editingCurrency.set(null);
    this.logSubmitError.set(null);
  }

  protected readonly taskFormName = signal('');
  protected readonly taskFormDescription = signal('');
  protected readonly taskFormIntervalKm = signal<number | null>(null);
  protected readonly taskFormIntervalMonths = signal<number | null>(null);
  protected readonly taskFormFirstDueKm = signal<number | null>(null);
  protected readonly taskFormFirstDueMonths = signal<number | null>(null);
  protected readonly taskFormOneTime = signal(false);
  protected readonly taskFormActive = signal(true);
  protected readonly editingTaskId = signal<number | null>(null);
  /**
   * Last maintenance of the task in the form, `null` while it has none (or for a new task). With one, its interval
   * counts from there and the first due fields have no effect, so they are hidden (frontend#168).
   */
  protected readonly taskFormLastService = signal<{ date?: string; mileage?: number } | null>(null);
  private readonly taskFormNeverPerformed = computed(() => this.taskFormLastService() === null);
  /**
   * The entered first due mileage is already behind the vehicle, so the task would be overdue at once – most
   * likely the last service was entered there instead of being recorded as maintenance (frontend#166). Saving
   * asks first (frontend#168); a never-done task that really is overdue can still be saved.
   */
  private readonly taskFormFirstDueKmPassed = computed(() => {
    const firstDueKm = this.taskFormFirstDueKm();
    const currentMileage = this.data.value()?.vehicle.currentMileage;
    return (
      this.taskFormNeverPerformed() &&
      firstDueKm !== null &&
      currentMileage !== undefined &&
      firstDueKm < currentMileage
    );
  });
  protected readonly savingTask = signal(false);
  /** Translation key of the error to show. */
  protected readonly taskSubmitError = signal<string | null>(null);
  /** Translation key of the error of the last delete attempt, shown above the task list. */
  protected readonly taskDeleteError = signal<string | null>(null);

  protected startEditTask(task: MaintenanceTaskResponse): void {
    this.editingTaskId.set(task.id ?? null);
    this.taskFormName.set(task.name ?? '');
    this.taskFormDescription.set(task.description ?? '');
    this.taskFormIntervalKm.set(task.intervalKm ?? null);
    this.taskFormIntervalMonths.set(task.intervalMonths ?? null);
    this.taskFormFirstDueKm.set(task.firstDueKm ?? null);
    this.taskFormFirstDueMonths.set(task.firstDueMonths ?? null);
    this.taskFormLastService.set(
      task.lastServiceMileage == null && task.lastServiceDate == null
        ? null
        : {
            date: task.lastServiceDate ?? undefined,
            mileage: task.lastServiceMileage ?? undefined,
          },
    );
    this.taskFormOneTime.set(task.oneTime ?? false);
    this.taskFormActive.set(task.active ?? true);
    this.taskSubmitError.set(null);
  }

  protected cancelTaskEdit(): void {
    this.resetTaskForm();
  }

  protected submitTask(vehicle: VehicleResponse): void {
    if (this.savingTask() || vehicle.id === undefined || !this.taskFormName().trim()) {
      return;
    }
    if (!this.taskFormFirstDueKmPassed()) {
      this.saveTask(vehicle.id);
      return;
    }
    const vehicleId = vehicle.id;
    confirmAction(this.dialog, {
      title: 'taskForm.firstDuePassedTitle',
      message: 'taskForm.firstDueKmPassed',
      confirm: 'taskForm.saveAnyway',
      cancel: 'common.back',
      confirmStyle: 'primary',
    })
      .pipe(filter(Boolean))
      .subscribe(() => this.saveTask(vehicleId));
  }

  private saveTask(vehicleId: number): void {
    const name = this.taskFormName().trim();
    const request: MaintenanceTaskRequest = {
      name,
      // Always sent: the backend takes every field, a missing description would be deleted (#101).
      description: this.taskFormDescription().trim() || undefined,
      intervalKm: this.taskFormIntervalKm() ?? undefined,
      intervalMonths: this.taskFormIntervalMonths() ?? undefined,
      firstDueKm: this.taskFormFirstDueKm() ?? undefined,
      firstDueMonths: this.taskFormFirstDueMonths() ?? undefined,
      oneTime: this.taskFormOneTime(),
      active: this.taskFormActive(),
    };
    const taskId = this.editingTaskId();
    const request$ =
      taskId === null
        ? this.tasksService.createMaintenanceTask(vehicleId, request)
        : this.tasksService.updateMaintenanceTask(vehicleId, taskId, request);

    this.savingTask.set(true);
    this.taskSubmitError.set(null);
    request$.subscribe({
      next: () => {
        this.savingTask.set(false);
        this.resetTaskForm();
        this.data.reload();
      },
      error: () => {
        this.savingTask.set(false);
        this.taskSubmitError.set('taskForm.saveError');
      },
    });
  }

  protected deleteTask(vehicle: VehicleResponse, task: MaintenanceTaskResponse): void {
    if (vehicle.id === undefined || task.id === undefined) {
      return;
    }
    const vehicleId = vehicle.id;
    const taskId = task.id;
    this.taskDeleteError.set(null);
    // What the history uses is not deleted (frontend#96): explain that instead of asking first.
    const uses = (this.data.value()?.logs ?? []).filter((log) =>
      (log.performedTaskIds ?? []).includes(taskId),
    ).length;
    if (uses > 0) {
      this.explainTaskInUse(vehicleId, task, uses);
      return;
    }
    confirmAction(this.dialog, {
      title: 'taskForm.deleteTitle',
      message: 'taskForm.confirmDelete',
      params: { name: task.name ?? '' },
      confirm: 'common.delete',
    })
      .pipe(
        filter(Boolean),
        switchMap(() => this.tasksService.deleteMaintenanceTask(vehicleId, taskId)),
      )
      .subscribe({
        next: () => {
          if (this.editingTaskId() === taskId) {
            this.resetTaskForm();
          }
          this.data.reload();
        },
        error: (error: unknown) => {
          // 409: a log performed it in the meantime.
          if (error instanceof HttpErrorResponse && error.status === 409) {
            this.explainTaskInUse(vehicleId, task, null);
            this.data.reload();
          } else {
            this.taskDeleteError.set('taskForm.deleteError');
          }
        },
      });
  }

  /** Re-activates a deactivated task; its due date follows from the last log as usual. */
  protected activateTask(vehicle: VehicleResponse, task: MaintenanceTaskResponse): void {
    if (vehicle.id !== undefined) {
      this.setTaskActive(vehicle.id, task, true);
    }
  }

  /** Why the task cannot be deleted; offers to deactivate it if it is still active. */
  private explainTaskInUse(
    vehicleId: number,
    task: MaintenanceTaskResponse,
    uses: number | null,
  ): void {
    const active = task.active !== false;
    showInfo(this.dialog, {
      title: 'taskForm.inUseTitle',
      message:
        uses === null
          ? 'taskForm.inUseNow'
          : uses === 1
            ? 'taskForm.inUseOne'
            : 'taskForm.inUseMany',
      hint: active ? 'taskForm.inUseHintDeactivate' : 'taskForm.inUseHintInactive',
      params: { name: task.name ?? '', count: uses },
      action: active ? 'taskForm.deactivate' : undefined,
    })
      .pipe(filter(Boolean))
      .subscribe(() => this.setTaskActive(vehicleId, task, false));
  }

  /** Switches a task on or off; everything else of the task stays as it is. */
  private setTaskActive(vehicleId: number, task: MaintenanceTaskResponse, active: boolean): void {
    if (task.id === undefined) {
      return;
    }
    this.taskDeleteError.set(null);
    const request: MaintenanceTaskRequest = {
      name: task.name ?? '',
      description: task.description,
      intervalKm: task.intervalKm,
      intervalMonths: task.intervalMonths,
      firstDueKm: task.firstDueKm,
      firstDueMonths: task.firstDueMonths,
      oneTime: task.oneTime,
      active,
    };
    this.tasksService.updateMaintenanceTask(vehicleId, task.id, request).subscribe({
      next: () => this.data.reload(),
      error: () =>
        this.taskDeleteError.set(active ? 'taskForm.activateError' : 'taskForm.deactivateError'),
    });
  }

  private resetTaskForm(): void {
    this.editingTaskId.set(null);
    this.taskFormName.set('');
    this.taskFormDescription.set('');
    this.taskFormIntervalKm.set(null);
    this.taskFormIntervalMonths.set(null);
    this.taskFormFirstDueKm.set(null);
    this.taskFormFirstDueMonths.set(null);
    this.taskFormLastService.set(null);
    this.taskFormOneTime.set(false);
    this.taskFormActive.set(true);
    this.taskSubmitError.set(null);
  }
}

/** Adds the id to the set, or removes it if it is already there. */
function toggle(ids: WritableSignal<ReadonlySet<number>>, id: number | undefined): void {
  if (id === undefined) {
    return;
  }
  ids.update((current) => {
    const next = new Set(current);
    if (!next.delete(id)) {
      next.add(id);
    }
    return next;
  });
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatIsoDate(iso: string | undefined, locale: string): string {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime())
    ? formatDate(date, 'mediumDate', locale)
    : (iso ?? '');
}
