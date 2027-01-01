import { Check, RotateCcw, X } from "lucide-react";
import { formatTime } from "../constants/defaults";
import type { AIEditProposal } from "../types";

interface Props {
  proposals: AIEditProposal[];
  busyProposalId: string | null;
  message: string | null;
  onApply: (proposalId: string) => void;
  onDiscard: (proposalId: string) => void;
  onUndo: (proposalId: string) => void;
}

export function AIProposalReview({
  proposals,
  busyProposalId,
  message,
  onApply,
  onDiscard,
  onUndo,
}: Props) {
  const pending = proposals.filter((proposal) => proposal.status === "pending");
  const applied = proposals
    .filter((proposal) => proposal.status === "applied")
    .sort((left, right) => right.updated_at.localeCompare(left.updated_at))[0];

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-white">AI edit proposals</h2>
        <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
          Re-analysis never changes clips by itself. Applying a proposal replaces the current clip
          set; it can be undone until those clips are edited.
        </p>
      </div>

      {message && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
          {message}
        </div>
      )}

      {pending.map((proposal) => {
        const busy = busyProposalId === proposal.id;
        return (
          <article
            key={proposal.id}
            className="rounded-xl border border-violet-500/30 bg-violet-500/5 p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-violet-200">Replace clip set</span>
              <span className="text-[10px] text-zinc-500">
                {proposal.achieved_clip_count}/{proposal.requested_clip_count} requested
              </span>
            </div>
            {proposal.shortfall_reason && (
              <p className="mt-2 text-[11px] leading-relaxed text-amber-200">
                {proposal.shortfall_reason}
              </p>
            )}

            <div className="mt-3 grid grid-cols-2 gap-2">
              <ClipList heading={`Before (${proposal.before_clips.length})`} clips={proposal.before_clips} />
              <ClipList heading={`After (${proposal.after_clips.length})`} clips={proposal.after_clips} />
            </div>

            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => onApply(proposal.id)}
                className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-violet-600 px-2 py-2 text-[11px] font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                Apply
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onDiscard(proposal.id)}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-2 text-[11px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
              >
                <X className="h-3.5 w-3.5" />
                Discard
              </button>
            </div>
          </article>
        );
      })}

      {applied && (
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
          <p className="text-xs font-medium text-emerald-200">Proposal applied</p>
          <p className="mt-1 text-[11px] text-zinc-500">
            Undo is available only while the applied clips are unchanged.
          </p>
          <button
            type="button"
            disabled={busyProposalId === applied.id}
            onClick={() => onUndo(applied.id)}
            className="mt-3 inline-flex w-full items-center justify-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-2 text-[11px] text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Undo proposal
          </button>
        </div>
      )}

      {pending.length === 0 && !applied && (
        <p className="rounded-xl border border-dashed border-zinc-800 p-4 text-center text-xs text-zinc-500">
          No proposals to review. Choose “Re-run AI” to generate one.
        </p>
      )}
    </div>
  );
}

function ClipList({
  heading,
  clips,
}: {
  heading: string;
  clips: AIEditProposal["after_clips"];
}) {
  return (
    <div className="min-w-0 rounded-lg border border-zinc-800 bg-zinc-950/70 p-2">
      <h3 className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
        {heading}
      </h3>
      <ul className="mt-2 space-y-2">
        {clips.slice(0, 5).map((clip) => (
          <li key={clip.id} className="min-w-0">
            <p className="truncate text-[10px] text-zinc-200" title={clip.title}>
              {clip.title}
            </p>
            <p className="font-mono text-[9px] text-zinc-500">
              {formatTime(clip.start_time, true)}–{formatTime(clip.end_time, true)}
            </p>
          </li>
        ))}
        {clips.length > 5 && (
          <li className="text-[9px] text-zinc-500">and {clips.length - 5} more</li>
        )}
        {clips.length === 0 && <li className="text-[10px] text-zinc-600">No clips</li>}
      </ul>
    </div>
  );
}
