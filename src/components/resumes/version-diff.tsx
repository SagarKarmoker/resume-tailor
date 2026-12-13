import type { BlockDiff, DiffSegment, DocumentDiff } from "@/domain/document/diff";
import { Badge } from "@/components/ui/badge";

/**
 * Side-by-side review (R-58, R-60).
 *
 * Server-rendered on purpose: the comparison is derived state, so it is built once per request and
 * needs no client JS. Each section is a two-column table with a caption and column headers, which
 * keeps the pairing "original block ↔ tailored block" readable for sighted users and explicit for
 * screen readers. Unchanged text stays visible but dimmed; edits are marked word by word.
 */
function Segments({ segments, side }: { segments: DiffSegment[]; side: "before" | "after" }) {
  return (
    <>
      {segments.map((segment, index) =>
        segment.changed ? (
          <mark
            key={index}
            className={
              side === "before"
                ? "rounded-sm bg-destructive/10 text-muted-foreground line-through decoration-destructive/60"
                : "rounded-sm bg-success/15 text-foreground"
            }
          >
            {segment.text}
          </mark>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  );
}

function Cell({ block, side }: { block: BlockDiff; side: "before" | "after" }) {
  const segments = side === "before" ? block.before : block.after;

  return (
    <td className="w-1/2 align-top px-3 py-2">
      {segments.length === 0 ? (
        <span className="text-muted-foreground/70">—</span>
      ) : (
        <p
          className={
            block.status === "unchanged"
              ? "whitespace-pre-wrap text-muted-foreground"
              : "whitespace-pre-wrap"
          }
        >
          <Segments segments={segments} side={side} />
        </p>
      )}
    </td>
  );
}

function statusLabel(block: BlockDiff): string {
  if (block.status === "added") return "Added by the renderer";
  if (block.status === "removed") return "Missing from the generated file";
  if (block.locked && block.status === "changed") return "Identity block changed";
  return "Changed";
}

export function VersionDiff({ diff }: { diff: DocumentDiff }) {
  const { stats } = diff;
  const changed = stats.changedBlocks + stats.addedBlocks + stats.removedBlocks;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant={changed === 0 ? "muted" : "warning"}>
          {changed === 0 ? "No text changes" : `${changed} changed`}
        </Badge>
        <Badge variant="muted">{stats.unchangedBlocks} unchanged</Badge>
        {stats.addedBlocks > 0 ? (
          <Badge variant="destructive">{stats.addedBlocks} added</Badge>
        ) : null}
        {stats.removedBlocks > 0 ? (
          <Badge variant="destructive">{stats.removedBlocks} missing</Badge>
        ) : null}
        <span className="flex items-center gap-2 text-muted-foreground">
          <span className="rounded-sm bg-success/15 px-1">added</span>
          <span className="rounded-sm bg-destructive/10 px-1 line-through">removed</span>
        </span>
      </div>

      {diff.sections.map((section) => (
        <section key={section.id} className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold tracking-tight">
            {section.title}
            {section.titleBefore !== section.titleAfter && section.titleBefore.length > 0 ? (
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                was “{section.titleBefore}”
              </span>
            ) : null}
          </h2>

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full table-fixed border-collapse text-sm">
              <caption className="sr-only">
                {section.title}: original and tailored text, block by block
              </caption>
              <thead>
                <tr className="bg-muted/60">
                  <th
                    scope="col"
                    className="w-1/2 border-b border-border px-3 py-2 text-left text-xs font-medium text-muted-foreground"
                  >
                    Original
                  </th>
                  <th
                    scope="col"
                    className="w-1/2 border-b border-border border-l px-3 py-2 text-left text-xs font-medium text-muted-foreground"
                  >
                    Tailored
                  </th>
                </tr>
              </thead>
              <tbody>
                {section.blocks.map((block, index) => (
                  <tr
                    key={`${block.id}-${index}`}
                    className={index > 0 ? "border-t border-border/60" : undefined}
                  >
                    <Cell block={block} side="before" />
                    <td
                      className="w-1/2 border-l border-border/60 align-top px-3 py-2"
                      aria-label={block.status === "unchanged" ? undefined : statusLabel(block)}
                    >
                      {block.status === "unchanged" ? (
                        <p className="whitespace-pre-wrap text-muted-foreground">
                          <Segments segments={block.after} side="after" />
                        </p>
                      ) : block.after.length === 0 ? (
                        <span className="text-muted-foreground/70">—</span>
                      ) : (
                        <p className="whitespace-pre-wrap">
                          <Segments segments={block.after} side="after" />
                          {block.status !== "changed" ? (
                            <span className="mt-1 block text-xs text-muted-foreground">
                              {statusLabel(block)}
                            </span>
                          ) : null}
                          {block.locked ? (
                            <span className="mt-1 block text-xs font-medium text-destructive">
                              {statusLabel(block)}
                            </span>
                          ) : null}
                        </p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
