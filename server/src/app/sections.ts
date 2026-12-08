// Dashboard sections (ADR 0019): titled parts of the page, each with its own
// grid. Folding one on the page is local to the browser; only `collapsed`, the
// state it opens in, is saved.
import { NotFoundError, ValidationError } from "../domain/errors.ts";
import { type Section, type SectionInput, SectionInputSchema } from "../domain/widget.ts";
import type { Deps } from "../ports/deps.ts";

type SectionDeps = Pick<Deps, "state">;
export type Move = "up" | "down";

function parse(input: unknown): SectionInput {
  const parsed = SectionInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(
      "The section is invalid",
      parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  return parsed.data;
}

export const listSections = (deps: SectionDeps) => deps.state.listSections();

export const createSection = async (deps: SectionDeps, input: unknown) =>
  deps.state.insertSection(parse(input));

/**
 * The new position of a section moved one place up or down: between its new
 * neighbours, so only this section is written. Unchanged at either end.
 */
export function movedPosition(sections: readonly Section[], id: string, move: Move): number {
  const i = sections.findIndex((s) => s.id === id);
  const self = sections[i];
  if (!self) throw new NotFoundError(`Section ${id} does not exist`);
  const step = move === "up" ? -1 : 1;
  const next = sections[i + step];
  if (!next) return self.position;
  const beyond = sections[i + 2 * step];
  return beyond ? (next.position + beyond.position) / 2 : next.position + step;
}

export async function updateSection(
  deps: SectionDeps,
  id: string,
  input: { title: unknown; collapsed: unknown; move?: Move | undefined; version: number },
): Promise<Section> {
  const fields = parse({ title: input.title, collapsed: input.collapsed });
  const sections = await deps.state.listSections();
  const current = sections.find((s) => s.id === id);
  if (!current) throw new NotFoundError(`Section ${id} does not exist`);
  const position = input.move ? movedPosition(sections, id, input.move) : current.position;
  return deps.state.updateSection(id, { ...fields, position }, input.version);
}

export const deleteSection = (deps: SectionDeps, id: string, version: number) =>
  deps.state.deleteSection(id, version);

/** A widget names a section that exists; otherwise it is a validation error, not a 404. */
export async function checkSection(deps: SectionDeps, sectionId: string): Promise<void> {
  const sections = await deps.state.listSections();
  if (!sections.some((s) => s.id === sectionId)) {
    throw new ValidationError("The section does not exist", [
      { path: "sectionId", message: "pick a section on the dashboard" },
    ]);
  }
}
