import type { BlockDiff, DiffSegment, DocumentDiff } from "@/domain/document/diff";
import { Badge } from "@/components/ui/badge";

/**
 * Side-by-side review (R-58, R-60).
 *
 * Server-rendered on purpose: the comparison is derived state, so it is built once per request and
 * needs no client JS. Each block pairs the original text with the tailored text; unchanged text
 * stays visible but dimmed, and edits are marked word by word.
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
                ? "rounded-sm bg-destructive/15 line-through decoration-destructive"
                : "rounded-sm bg-success/20 text-foreground underline decoration-success decoration-2 underline-offset-2"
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
          <span className="rounded-sm bg-success/20 px-1">added</span>
          <span className="rounded-sm bg-destructive/15 px-1 line-through decoration-destructive">
            removed
          </span>
        </span>
      </div>

      {diff.sections.map((section) => (
        <section key={section.id} className="flex min-w-0 flex-col gap-3">
          <h2 className="text-base font-semibold">
            {section.title}
            {section.titleBefore !== section.titleAfter && section.titleBefore.length > 0 ? (
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                was “{section.titleBefore}”
              </span>
            ) : null}
          </h2>

          <div className="flex flex-col gap-4">
            {section.blocks.map((block, index) => {
              const isChanged = block.status !== "unchanged";
              return (
                <article
                  key={`${block.id}-${index}`}
                  aria-label={isChanged ? statusLabel(block) : undefined}
                  className={`grid min-w-0 gap-3 rounded-xl border border-border p-4 md:grid-cols-2 md:gap-4 ${
                    isChanged ? "bg-warning/5 ring-1 ring-warning/40" : "bg-card"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">Original</p>
                    <div className="mt-1">
                      {block.before.length === 0 ? (
                        <span className="text-muted-foreground/70">—</span>
                      ) : (
                        <p
                          className={
                            block.status === "unchanged"
                              ? "text-sm whitespace-pre-wrap text-muted-foreground"
                              : "text-sm whitespace-pre-wrap break-words"
                          }
                        >
                          <Segments segments={block.before} side="before" />
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">Tailored</p>
                    <div className="mt-1">
                      {block.status === "unchanged" ? (
                        <p className="text-sm whitespace-pre-wrap text-muted-foreground">
                          <Segments segments={block.after} side="after" />
                        </p>
                      ) : block.after.length === 0 ? (
                        <span className="text-muted-foreground/70">—</span>
                      ) : (
                        <p className="text-sm whitespace-pre-wrap break-words">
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
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
