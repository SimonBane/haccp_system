import type { EntryLogColumn, EntryLogRow } from "../entry-log";
import {
  JOURNAL_SHAPE,
  type ChecklistGroup,
  type GridRow,
  type JournalDocument,
} from "../journal-document";
import type { JournalSummary } from "../journals";
import type { JournalPdfLabels } from "./labels";

// Deterministic journals shaped like real Bulgarian meat-shop forms, for layout tests and benchmarks.

export const TEST_LABELS: JournalPdfLabels = {
  documentTitle: "Дневници",
  brand: "SafeCheck",
  empty: { title: "Празно", description: "Няма записи" },
  columns: {
    date: "Дата",
    time: "Час",
    item: "Обект",
    task: "Задача",
    result: "Резултат",
    by: "Изпълнил",
    correctiveAction: "Коригиращо действие",
    whatFailed: "Какво",
  },
  status: {
    done: "Изпълнена",
    fail: "Неуспешна",
    missed: "Пропусната",
    open: "Отворена",
    voided: "Анулирана",
  },
  lateSuffix: "закъсняла",
  unknownUser: "Неизвестен",
  entryCount: (count) => `${count} записа`,
  norm: "Норма",
  noAction: "Няма",
  voidedAt: (time) => `${time} анулирана`,
  sheetSummary: (summary) => `${summary.done} от ${summary.total}`,
  limit: (limit) => `граница ${limit}`,
  checkedBy: "Проверил",
  signatureDate: "Дата",
  page: (page, total) => `Стр. ${page} от ${total}`,
  continued: "продължение",
  deviationsTitle: "Отклонения",
  deviationsEmpty: "Няма",
};

const FIELDS: { label: string; answer: string; numeric?: boolean }[] = [
  { label: "Доставчик", answer: "Месокомбинат Ловеч АД" },
  { label: "Продукт", answer: "Свински бут без кост, охладен" },
  { label: "Партиден номер", answer: "L26110-1/BG0401234" },
  { label: "Температура при приемане", answer: "2,5 °C", numeric: true },
  { label: "Срок на годност", answer: "28.11.2026" },
  {
    label: "Състояние на опаковката и транспортното средство",
    answer: "Отговаря на изискванията",
  },
  {
    label: "Суровина — партида и доставчик",
    answer: "Свински бут L26110-1, Кен АД",
  },
  { label: "Температура след мелене", answer: "5,1 °C", numeric: true },
  { label: "Количество, кг", answer: "42,5" },
  { label: "Състояние на месомелачката", answer: "Изправна" },
  { label: "Проверка за чужди тела", answer: "Няма" },
  {
    label: "Подправки и добавки — партиди",
    answer: "Сол L88, черен пипер L1207",
  },
  { label: "Етикетиране", answer: "Съответства" },
  { label: "Смяна", answer: "Първа" },
  { label: "Линия", answer: "Линия 2" },
  { label: "Оператор на машината", answer: "Иван Петров" },
  { label: "Температура в помещението", answer: "11 °C", numeric: true },
  { label: "Влажност", answer: "62 %" },
  { label: "Опаковка — партида", answer: "PA/PE L5521" },
  { label: "Брой опаковки", answer: "85" },
];

const PEOPLE = [
  "Иван Иванов",
  "Петър Петров",
  "Мария Георгиева",
  "Борислав Константинов",
];
const ACTION =
  "Партидата е върната на доставчика, съставен е протокол за несъответствие и е уведомен управителят.";

const pad = (label: string, length: number | undefined) =>
  length === undefined || label.length >= length
    ? label
    : `${label} ${"контрол на условията при приемане ".repeat(10)}`
        .slice(0, length)
        .trim();

const date = (day: number) => `${String(day + 1).padStart(2, "0")}.11.2026`;
const time = (index: number) =>
  `${String(7 + index * 2).padStart(2, "0")}:${String((index * 25) % 60).padStart(2, "0")}`;

function summary(id: string, name: string, statuses: string[]): JournalSummary {
  return {
    id,
    name,
    total: statuses.length,
    done: statuses.filter((status) => status === "done" || status === "fail")
      .length,
    late: 0,
    failed: statuses.filter((status) => status === "fail").length,
    missed: statuses.filter((status) => status === "missed").length,
  };
}

export type LogFixture = {
  fields: number;
  days: number;
  rowsPerDay: number;
  labelLength?: number;
  answer?: (field: number, row: number) => string;
  /** Every n-th row fails its first reading and carries a corrective action. */
  failEvery?: number;
  /** Starts the field list further in, for forms with shorter labels and answers. */
  offset?: number;
  multiline?: (field: number) => boolean;
};

export function logDocument(options: LogFixture): JournalDocument {
  const name = "Входящ контрол на суровини и опаковъчни материали";
  const offset = options.offset ?? 0;
  const fieldAt = (index: number) => FIELDS[(index + offset) % FIELDS.length]!;
  const columns: EntryLogColumn[] = Array.from(
    { length: options.fields },
    (_, index) => {
      const field = fieldAt(index);
      const label =
        index + offset < FIELDS.length
          ? field.label
          : `${field.label} ${index + 1}`;
      return {
        fieldId: `f${index}`,
        label: pad(label, options.labelLength),
        numeric: field.numeric ?? false,
        multiline: options.multiline?.(index) ?? false,
      };
    },
  );
  const firstNumeric = columns.findIndex((column) => column.numeric);

  let rowIndex = 0;
  const days = Array.from({ length: options.days }, (_, day) => ({
    date: date(day),
    rows: Array.from({ length: options.rowsPerDay }, (_, slot): EntryLogRow => {
      const index = rowIndex++;
      const fails =
        options.failEvery !== undefined &&
        (index + 1) % options.failEvery === 0;
      return {
        id: `row-${index}`,
        targetId: null,
        date: date(day),
        time: time(slot),
        targetName: null,
        itemName: null,
        areaName: null,
        status: fails ? "fail" : "done",
        late: false,
        onDemand: true,
        cells: columns.map((_, field) => ({
          text: options.answer?.(field, index) ?? fieldAt(field).answer,
          fails: fails && field === Math.max(firstNumeric, 0),
        })),
        correctiveAction: fails ? ACTION : null,
        recordedBy: PEOPLE[index % PEOPLE.length]!,
      };
    }),
  }));
  const rows = days.flatMap((day) => day.rows);

  return {
    id: "log",
    name,
    summary: summary(
      "log",
      name,
      rows.map((row) => row.status),
    ),
    wide: false,
    body: {
      shape: JOURNAL_SHAPE.LOG,
      log: {
        columns,
        rows,
        groups: [
          {
            key: "all",
            targetName: null,
            norms: columns.map((column) => (column.numeric ? "≤ 4 °C" : null)),
            rows,
            days,
          },
        ],
        wide: false,
      },
    },
  };
}

export type GridFixture = { times: number; days: number; blocks: number };

export function gridDocument(options: GridFixture): JournalDocument {
  const name = "Температура на хладилни съоръжения";
  const times = Array.from({ length: options.times }, (_, index) =>
    time(index),
  );
  const blocks = Array.from({ length: options.blocks }, (_, block) => ({
    key: `block-${block}`,
    targetName: `Хладилна витрина за охладено месо №${block + 1}`,
    norm: "≤ 4 °C",
    rows: Array.from({ length: options.days }, (_, day): GridRow => ({
      date: date(day),
      cells: times.map((_, slot) => ({
        text: `${(2 + slot * 0.4).toFixed(1).replace(".", ",")} °C`,
        fails: false,
        missed: false,
        open: false,
        voided: false,
        late: false,
      })),
      correctiveActions: [],
      voidedTimes: [],
      recordedBy: [PEOPLE[day % 2]!, PEOPLE[(day + 1) % 2]!],
    })),
  }));
  const statuses = blocks.flatMap((block) =>
    block.rows.flatMap((row) => row.cells.map(() => "done")),
  );

  return {
    id: "grid",
    name,
    summary: summary("grid", name, statuses),
    wide: false,
    body: { shape: JOURNAL_SHAPE.GRID, grid: { times, blocks } },
  };
}

export type ChecklistFixture = {
  questions: number;
  dates: number;
  /** Zero puts every item in one group without an area. */
  areas: number;
  itemsPerArea: number;
};

const QUESTIONS = [
  { label: "Почистено", answer: "Да" },
  { label: "Дезинфекцирано", answer: "Да" },
  { label: "Използван препарат и концентрация", answer: "Suma Bac D10, 1,5 %" },
  { label: "Визуален контрол след измиване", answer: "Чисто" },
];
const AREAS = ["Зала за разфасовка", "Търговска зала", "Склад за опаковки"];
const ITEMS = [
  "Месомелачка",
  "Работни маси и дъски за рязане",
  "Под и подови сифони",
  "Стени",
  "Хладилна витрина за охладено месо",
  "Везни и касов плот",
  "Банциг",
];

export function checklistDocument(options: ChecklistFixture): JournalDocument {
  const name = "Почистване и дезинфекция";
  const columns: EntryLogColumn[] = Array.from(
    { length: options.questions },
    (_, index) => ({
      fieldId: `q${index}`,
      label: QUESTIONS[index % QUESTIONS.length]!.label,
      numeric: false,
      multiline: false,
    }),
  );
  const areaNames =
    options.areas === 0 ? [null] : AREAS.slice(0, options.areas);

  let rowIndex = 0;
  const sheets = Array.from({ length: options.dates }, (_, day) => {
    const groups: ChecklistGroup[] = areaNames.map((area, areaIndex) => ({
      area,
      rows: Array.from({ length: options.itemsPerArea }, (_, item) => {
        const index = rowIndex++;
        const itemName =
          ITEMS[(areaIndex * options.itemsPerArea + item) % ITEMS.length]!;
        return {
          id: `check-${index}`,
          targetId: `target-${areaIndex}-${item}`,
          date: date(day),
          time: "18:30",
          targetName: area === null ? itemName : `${area} › ${itemName}`,
          itemName,
          areaName: area,
          status: "done" as const,
          late: false,
          onDemand: false,
          cells: columns.map((_, field) => ({
            text: QUESTIONS[field % QUESTIONS.length]!.answer,
            fails: false,
          })),
          correctiveAction: null,
          recordedBy: PEOPLE[index % PEOPLE.length]!,
        };
      }),
    }));
    const count = groups.reduce((sum, group) => sum + group.rows.length, 0);
    return {
      key: `sheet-${day}`,
      date: date(day),
      time: "18:30",
      summary: { total: count, done: count, failed: 0, missed: 0 },
      groups,
    };
  });
  const statuses = sheets.flatMap((sheet) =>
    sheet.groups.flatMap((group) => group.rows.map((row) => row.status)),
  );

  return {
    id: "checklist",
    name,
    summary: summary("checklist", name, statuses),
    wide: false,
    body: { shape: JOURNAL_SHAPE.CHECKLIST, checklist: { columns, sheets } },
  };
}
