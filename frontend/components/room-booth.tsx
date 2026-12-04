"use client";

import {
  Check,
  ChevronLeft,
  Clock3,
  Copy,
  Download,
  Link2,
  Lock,
  Plus,
  RotateCcw,
  Timer,
  Upload,
} from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { backdropName } from "@/lib/backgrounds";
import { duoLayout, type RoomStatus } from "@/lib/layouts";
import { downloadPhoto, duoCrop } from "@/lib/photos";
import { poseHint } from "@/lib/poses";
import {
  fetchStatus,
  mergeStatus,
  RequestError,
  roomRequest,
} from "@/lib/room-client";
import { Capture } from "./capture";
import { Preview } from "./preview";
import { SequenceCapture } from "./sequence-capture";
import { useRoomArtwork } from "./use-room-artwork";

const roomLink = () => window.location.href;
const serverLink = () => null;

function subscribeLink(read: () => void) {
  window.addEventListener("hashchange", read);
  return () => window.removeEventListener("hashchange", read);
}

function useRoom(id: string, token: string | null) {
  const [status, setStatus] = useState<RoomStatus | null>(null);
  const [problem, setProblem] = useState<{
    message: string;
    terminal: boolean;
  } | null>(null);

  useEffect(() => {
    if (token === null) return;
    const controller = new AbortController();
    let pending = false;
    let terminal = false;
    const refresh = async () => {
      if (pending || terminal || document.hidden) return;
      pending = true;
      try {
        const next = await fetchStatus(id, token, {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(12000),
          ]),
        });
        if (controller.signal.aborted) return;
        setStatus((previous) => mergeStatus(previous, next));
        setProblem(null);
      } catch (failure) {
        if (controller.signal.aborted) return;
        terminal =
          failure instanceof RequestError &&
          [404, 410].includes(failure.status);
        setProblem({
          terminal,
          message:
            failure instanceof RequestError
              ? failure.message
              : "Could not reach the room. Retrying…",
        });
      } finally {
        pending = false;
      }
    };
    void refresh();
    const interval = window.setInterval(refresh, 5000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [token, id]);

  return { status, setStatus, problem };
}

function usePortrait(id: string, token: string, ready: boolean, retry: number) {
  const [portrait, setPortrait] = useState<{ blob: Blob; url: string } | null>(
    null,
  );
  const [failure, setFailure] = useState({ retry: -1, message: "" });
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    let url: string | undefined;
    roomRequest(id, token, {
      result: true,
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
    })
      .then((response) => response.blob())
      .then((blob) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setPortrait({ blob, url });
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setFailure({
            retry,
            message:
              reason instanceof RequestError
                ? reason.message
                : "Could not load the portrait.",
          });
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, token, ready, retry]);
  return {
    portrait: ready ? portrait : null,
    error: failure.retry === retry ? failure.message : "",
  };
}

function Invite({ url }: { url: string }) {
  const [feedback, setFeedback] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setFeedback("Link copied.");
    } catch {
      setFeedback("Select the link to copy it.");
    }
  }
  return (
    <div className="invite">
      <label htmlFor="guest-link">
        <Link2 size={17} /> Guest link
      </label>
      <div className="link-box">
        <input
          id="guest-link"
          value={url}
          readOnly
          onFocus={(event) => event.currentTarget.select()}
        />
        <button
          className="icon-button"
          title="Copy guest link"
          aria-label="Copy guest link"
          onClick={copy}
        >
          <Copy size={17} />
        </button>
      </div>
      <p className="panel-note" aria-live="polite">
        {feedback || "Send this to the person filling the right half."}
      </p>
    </div>
  );
}

export function RoomBooth({ id }: { id: string }) {
  const link = useSyncExternalStore(subscribeLink, roomLink, serverLink);
  return <RoomSession key={link} id={id} link={link} />;
}

function RoomSession({ id, link }: { id: string; link: string | null }) {
  const token = link === null ? null : new URL(link).hash.slice(1);
  const { status, setStatus, problem } = useRoom(id, token);
  const [drafts, setDrafts] = useState<Record<number, HTMLCanvasElement>>({});
  const [selection, setSelection] = useState<{
    row: number;
    editing: boolean;
  } | null>(null);
  const [retry, setRetry] = useState(0);
  const [poseGuide, setPoseGuide] = useState(false);
  const [timed, setTimed] = useState(false);
  const role = status?.role;
  const ready = Boolean(
    !problem?.terminal && status?.submitted.left && status.submitted.right,
  );
  const { portrait, error: portraitError } = usePortrait(
    id,
    token ?? "",
    ready,
    retry,
  );
  const mine = role && status?.submitted[role];
  const shotCount = status?.shotCount ?? 4;
  const sceneBackground = status?.sceneBackground ?? undefined;
  const { artwork, artworkError } = useRoomArtwork(
    id,
    token,
    status?.background === "custom" || sceneBackground === "custom",
  );
  const rows = Array.from({ length: shotCount }, (_, index) => index);
  const shared =
    !problem?.terminal && status && token
      ? { id, token, photos: status.photos }
      : undefined;
  const ownPhotos = status?.photos[status.role] ?? [];
  const targets = rows.flatMap((row) =>
    ownPhotos.includes(row) || drafts[row]
      ? []
      : [
          {
            row,
            slot: duoLayout(shotCount).slots[
              row * 2 + (role === "right" ? 1 : 0)
            ],
          },
        ],
  );
  const activeRow =
    selection && !ownPhotos.includes(selection.row)
      ? selection.row
      : rows.find((row) => !ownPhotos.includes(row));
  const showTimed = !mine && timed && targets.length > 0;
  const showEditor = !mine && activeRow !== undefined && !showTimed;

  return (
    <main className="shell inner" id="main-content" tabIndex={-1}>
      <Link className="back-button" href="/">
        <ChevronLeft size={18} /> All modes
      </Link>
      <h1>
        Split Duo<span className="headline-period">.</span>
      </h1>
      <p className="subhead">
        {role
          ? `You’re filling the ${role} side. Share ${shotCount === 1 ? "your photo" : "four photos"} to finish the print.`
          : "Share your photos and turn them into one print."}
      </p>
      <div className="booth-layout">
        <section className="panel work-panel">
          {problem && (
            <p className="error" role="alert">
              {problem.message}
            </p>
          )}
          {artworkError && (
            <p className="error" role="alert">
              {artworkError}
            </p>
          )}
          {!status && !problem && <p role="status">Opening room…</p>}
          {status && token && !problem?.terminal && (
            <>
              {status.guestToken && link && (
                <Invite url={new URL(`#${status.guestToken}`, link).href} />
              )}
              {sceneBackground !== undefined && (
                <p className="panel-note">
                  Shared backdrop is set to {backdropName(sceneBackground)}.
                </p>
              )}
              <p className="deadline">
                <Clock3 size={16} /> Link expires{" "}
                {new Date(status.expiresAt).toLocaleString()}
              </p>
              <p className="duo-progress" role="status">
                You shared {ownPhotos.length} of {shotCount}.{" "}
                {status.role === "left" ? "Guest" : "Host"} shared{" "}
                {
                  status.photos[status.role === "left" ? "right" : "left"]
                    .length
                }{" "}
                of {shotCount}.
              </p>
              <button
                type="button"
                className="secondary view-print"
                onClick={() =>
                  document.getElementById("duo-print-preview")?.focus()
                }
              >
                View print preview
              </button>
              {showTimed && (
                <SequenceCapture
                  targets={targets}
                  role={role}
                  duo={targets.length === shotCount ? { id, token } : undefined}
                  cutout={sceneBackground !== undefined}
                  poseGuide={poseGuide}
                  onPoseGuide={setPoseGuide}
                  onCancel={() => setTimed(false)}
                  onComplete={(photos) => {
                    setDrafts((current) => ({
                      ...current,
                      ...Object.fromEntries(
                        targets.map(({ row }, index) => [row, photos[index]]),
                      ),
                    }));
                    setSelection(null);
                    setTimed(false);
                  }}
                />
              )}
              {showEditor && (
                <div className="duo-editor">
                  {targets.length > 0 && (
                    <button
                      className="secondary timed-entry"
                      type="button"
                      onClick={() => setTimed(true)}
                    >
                      <Timer size={18} /> Start timed shoot
                    </button>
                  )}
                  {shotCount > 1 && (
                    <div
                      className="duo-shots"
                      role="group"
                      aria-label="Your photo slots"
                    >
                      {rows.map((row) => {
                        const saved = ownPhotos.includes(row);
                        return (
                          <button
                            key={row}
                            type="button"
                            className="secondary"
                            disabled={saved}
                            aria-pressed={activeRow === row}
                            onClick={() =>
                              setSelection({ row, editing: !drafts[row] })
                            }
                          >
                            {saved ? (
                              <Check size={15} aria-hidden="true" />
                            ) : (
                              <Plus size={15} aria-hidden="true" />
                            )}
                            <span>
                              Photo {row + 1}
                              {saved && (
                                <span className="visually-hidden"> shared</span>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {drafts[activeRow] &&
                  !(selection?.row === activeRow && selection.editing) ? (
                    <ShareDraft
                      key={activeRow}
                      id={id}
                      token={token}
                      row={activeRow}
                      photo={drafts[activeRow]}
                      cutout={sceneBackground !== undefined}
                      onShared={(next) => {
                        setStatus((previous) => mergeStatus(previous, next));
                        setDrafts((previous) => {
                          const remaining = { ...previous };
                          delete remaining[activeRow];
                          return remaining;
                        });
                      }}
                      onReplace={() =>
                        setSelection({ row: activeRow, editing: true })
                      }
                    />
                  ) : (
                    <Capture
                      key={activeRow}
                      sceneBackground={sceneBackground}
                      artwork={artwork}
                      slot={
                        duoLayout(shotCount).slots[
                          activeRow * 2 + (role === "right" ? 1 : 0)
                        ]
                      }
                      label={`Add photo ${activeRow + 1}`}
                      pose={{
                        hint: poseHint(activeRow, role),
                        enabled: poseGuide,
                        onChange: setPoseGuide,
                      }}
                      onSave={(photo) => {
                        setDrafts((previous) => ({
                          ...previous,
                          [activeRow]: photo,
                        }));
                        setSelection({ row: activeRow, editing: false });
                      }}
                    />
                  )}
                </div>
              )}
              {mine && !ready && (
                <div className="submission" role="status">
                  <div className="status-icon">
                    <Lock size={20} />
                  </div>
                  <h2>Your side is submitted</h2>
                  <p>
                    The other person can see your photos now. Keep your room
                    link so you can come back to download the print.
                  </p>
                </div>
              )}
              {ready && (
                <div className="submission">
                  <div className="status-icon">
                    <Check size={22} />
                  </div>
                  <h2>
                    Your {shotCount === 4 ? "strip" : "portrait"} is ready
                  </h2>
                  <p>
                    Both sides are complete. Either person can download the
                    print.
                  </p>
                  <button
                    className="primary enter-button"
                    disabled={!portrait}
                    onClick={() =>
                      portrait &&
                      downloadPhoto(portrait.blob, "photorange-duo.jpg")
                    }
                  >
                    <Download size={18} />{" "}
                    {portrait || portraitError
                      ? "Download photo"
                      : "Preparing photo…"}
                  </button>
                  {portraitError && (
                    <>
                      <p className="error" role="alert">
                        {portraitError}
                      </p>
                      <button
                        className="secondary enter-button"
                        onClick={() => setRetry(retry + 1)}
                      >
                        Retry preview
                      </button>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </section>
        <Preview
          mode="duo"
          background={shared ? status?.background : undefined}
          artwork={artwork}
          sceneBackground={shared ? sceneBackground : undefined}
          role={role}
          shotCount={shotCount}
          shared={shared}
          photos={rows.flatMap((row) =>
            !shared
              ? [null, null]
              : role === "right"
                ? [null, drafts[row] ?? null]
                : [drafts[row] ?? null, null],
          )}
          result={portrait?.url}
        />
      </div>
    </main>
  );
}

function ShareDraft({
  id,
  token,
  row,
  photo,
  cutout,
  onShared,
  onReplace,
}: {
  id: string;
  token: string;
  row: number;
  photo: HTMLCanvasElement;
  cutout: boolean;
  onShared: (status: RoomStatus) => void;
  onReplace: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function share() {
    setBusy(true);
    setError("");
    try {
      onShared(
        await fetchStatus(id, token, {
          row,
          body: await duoCrop(photo, cutout),
          signal: AbortSignal.timeout(40000),
        }),
      );
    } catch (failure) {
      setError(
        failure instanceof RequestError
          ? failure.message
          : "Couldn’t confirm the upload. Try sharing this photo again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="submission">
      <h2>Share photo {row + 1}</h2>
      <p>
        The other person will see this photo as soon as you share it. A shared
        photo is locked in.
      </p>
      <button
        className="primary enter-button"
        type="button"
        disabled={busy}
        onClick={share}
      >
        <Upload size={18} /> {busy ? "Sharing…" : `Share photo ${row + 1}`}
      </button>
      <button
        className="secondary enter-button"
        type="button"
        disabled={busy}
        onClick={onReplace}
      >
        <RotateCcw size={16} /> Replace photo
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
