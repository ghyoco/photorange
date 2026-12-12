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
  Timer,
  Upload,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { backdropName, backgroundStyle } from "@/lib/backgrounds";
import { duoLayout, type RoomStatus } from "@/lib/layouts";
import { downloadPhoto, duoCrop, type PhotoDraft } from "@/lib/photos";
import { poseHint } from "@/lib/poses";
import { RoomEvents } from "@/lib/room-events";
import {
  fetchStatus,
  mergeStatus,
  RequestError,
  roomRequest,
} from "@/lib/room-client";
import { Capture } from "./capture";
import { LivePrintPreview, Preview, TilePhoto } from "./preview";
import { SequenceCapture } from "./sequence-capture";
import { useRoomArtwork } from "./use-room-artwork";
import { useRoom } from "./use-room";

const roomLink = () => window.location.href;
const serverLink = () => null;
const LiveBooth = dynamic(
  () => import("./live-booth").then((module) => module.LiveBooth),
  {
    loading: () => <p role="status">Opening live stage…</p>,
  },
);

function subscribeLink(read: () => void) {
  window.addEventListener("hashchange", read);
  return () => window.removeEventListener("hashchange", read);
}

function useLivePrint() {
  const [print, setPrint] = useState<{ blob: Blob; url: string }>();
  const previousUrl = useRef<string | undefined>(undefined);
  const onPrint = useCallback((blob: Blob) => {
    const url = URL.createObjectURL(blob);
    if (previousUrl.current) URL.revokeObjectURL(previousUrl.current);
    previousUrl.current = url;
    setPrint({ blob, url });
  }, []);
  useEffect(
    () => () => {
      if (previousUrl.current) URL.revokeObjectURL(previousUrl.current);
    },
    [],
  );
  return { print, onPrint };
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

async function sharePhotos(
  id: string,
  token: string,
  photos: { row: number; photo: PhotoDraft }[],
  cutout: boolean,
  status: RoomStatus,
) {
  const results = await Promise.allSettled(
    photos.map(async ({ row, photo }) =>
      fetchStatus(id, token, {
        row,
        body: await duoCrop(photo.canvas, cutout),
        signal: AbortSignal.timeout(40_000),
      }),
    ),
  );
  const next = results.reduce(
    (current, result) =>
      result.status === "fulfilled"
        ? mergeStatus(current, result.value)
        : current,
    status,
  );
  const failure = results.findIndex(
    (result, index) =>
      result.status === "rejected" &&
      !next.photos[status.role].includes(photos[index].row),
  );
  const result = results[failure];
  const error =
    result?.status === "rejected"
      ? `Photo ${photos[failure].row + 1}: ${result.reason instanceof RequestError ? result.reason.message : "Upload could not be confirmed. Try again."}`
      : "";
  return { next, error };
}

function RoomSession({ id, link }: { id: string; link: string | null }) {
  const token = link === null ? null : new URL(link).hash.slice(1);
  const [events] = useState(() => new RoomEvents());
  const { status, setStatus, problem } = useRoom(id, token, events);
  const [drafts, setDrafts] = useState<Partial<Record<number, PhotoDraft>>>({});
  const [selection, setSelection] = useState<number | null>(null);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState("");
  const [retry, setRetry] = useState(0);
  const [poseGuide, setPoseGuide] = useState(false);
  const [timed, setTimed] = useState(false);
  const [live, setLive] = useState(false);
  const { print: livePrint, onPrint } = useLivePrint();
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
  const remaining = rows.filter((row) => !ownPhotos.includes(row));
  const targets = remaining.flatMap((row) =>
    drafts[row]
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
    selection !== null && remaining.includes(selection)
      ? selection
      : targets[0]?.row;
  const showTimed = !live && !mine && timed && targets.length > 0;

  async function share() {
    if (!status || !token || sharing || activeRow !== undefined) return;
    const photos = remaining.flatMap((row) => {
      const photo = drafts[row];
      return photo ? [{ row, photo }] : [];
    });
    if (!photos.length || photos.length !== remaining.length) return;
    setShareError("");
    setSharing(true);
    try {
      const { next, error } = await sharePhotos(
        id,
        token,
        photos,
        sceneBackground !== undefined,
        status,
      );
      setStatus((previous) => mergeStatus(previous, next));
      setDrafts((previous) =>
        Object.fromEntries(
          Object.entries(previous).filter(
            ([row]) => !next.photos[next.role].includes(Number(row)),
          ),
        ),
      );
      setShareError(error);
    } finally {
      setSharing(false);
    }
  }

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
                {live ? "View live strip preview" : "View print preview"}
              </button>
              {live ? (
                <LiveBooth
                  id={id}
                  token={token}
                  role={status.role}
                  background={sceneBackground ?? status.background}
                  artwork={artwork}
                  print={livePrint?.blob}
                  onPrint={onPrint}
                  onLeave={() => setLive(false)}
                />
              ) : (
                !showTimed && (
                  <button
                    type="button"
                    className="secondary"
                    disabled={
                      (sceneBackground ?? status.background) === "custom" &&
                      !artwork
                    }
                    onClick={() => setLive(true)}
                  >
                    Join Live Duo
                  </button>
                )
              )}
              {showTimed && (
                <SequenceCapture
                  targets={targets}
                  role={role}
                  duo={
                    targets.length === shotCount
                      ? { id, token, events }
                      : undefined
                  }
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
              {!mine && !showTimed && !live && (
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
                  {(shotCount > 1 || drafts[0]) && (
                    <div
                      className="duo-shots"
                      role="group"
                      aria-label="Your photo slots"
                    >
                      {rows.map((row) => {
                        const saved = ownPhotos.includes(row);
                        const draft = drafts[row];
                        return (
                          <button
                            key={row}
                            type="button"
                            className="secondary"
                            disabled={saved || sharing}
                            aria-pressed={activeRow === row}
                            onClick={() => setSelection(row)}
                          >
                            {saved ? (
                              <Check size={15} aria-hidden="true" />
                            ) : draft ? (
                              <span
                                className="duo-thumbnail"
                                style={
                                  sceneBackground === undefined
                                    ? undefined
                                    : backgroundStyle(
                                        sceneBackground,
                                        false,
                                        artwork,
                                      )
                                }
                              >
                                <TilePhoto source={draft.canvas} decorative />
                              </span>
                            ) : (
                              <Plus size={15} aria-hidden="true" />
                            )}
                            <span>
                              {draft && !saved ? "Edit photo" : "Photo"}{" "}
                              {row + 1}
                              {saved && (
                                <span className="visually-hidden"> shared</span>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {activeRow !== undefined ? (
                    <Capture
                      key={activeRow}
                      initialPhoto={drafts[activeRow]}
                      sceneBackground={sceneBackground}
                      artwork={artwork}
                      slot={
                        duoLayout(shotCount).slots[
                          activeRow * 2 + (role === "right" ? 1 : 0)
                        ]
                      }
                      label={`${drafts[activeRow] ? "Edit" : "Add"} photo ${activeRow + 1}`}
                      onCancel={
                        selection === null
                          ? undefined
                          : () => setSelection(null)
                      }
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
                        setSelection(null);
                      }}
                    />
                  ) : (
                    <div className="submission">
                      <h2>
                        Review your {shotCount === 1 ? "photo" : "photos"}
                      </h2>
                      <p>
                        Your partner can see these photos after you share them.
                        Shared photos are locked.
                      </p>
                      <button
                        className="primary enter-button"
                        type="button"
                        disabled={sharing}
                        onClick={share}
                      >
                        <Upload size={18} />{" "}
                        {shotCount === 1
                          ? "Share photo"
                          : `Share ${remaining.length} ${remaining.length === 1 ? "photo" : "photos"}`}
                      </button>
                      {sharing && <p role="status">Sharing your photos…</p>}
                      {shareError && (
                        <p className="error" role="alert">
                          {shareError}
                        </p>
                      )}
                    </div>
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
        {live && shared ? (
          <LivePrintPreview result={livePrint?.url} />
        ) : (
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
                  ? [null, drafts[row]?.canvas ?? null]
                  : [drafts[row]?.canvas ?? null, null],
            )}
            result={portrait?.url}
          />
        )}
      </div>
    </main>
  );
}
