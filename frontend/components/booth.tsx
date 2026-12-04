"use client";

import {
  Camera,
  CircleHelp,
  Check,
  Flower2,
  Grid2X2,
  Rows3,
  SplitSquareHorizontal,
  Images,
} from "lucide-react";
import { useRef, useState } from "react";
import Link from "next/link";
import { layouts, type Mode } from "@/lib/layouts";
import type { Background } from "@/lib/backgrounds";
import { BackgroundPicker } from "./background-picker";
import { SamplePrint } from "./sample-print";
import { RoomBooth } from "./room-booth";
import { SoloBooth } from "./solo-booth";

const modes = [
  { id: "duo", icon: SplitSquareHorizontal },
  { id: "strip", icon: Rows3 },
  { id: "grid", icon: Grid2X2 },
] as const;

function BoothHeader() {
  const help = useRef<HTMLDialogElement>(null);
  return (
    <header className="site-header">
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("main-content")?.focus();
        }}
      >
        Skip to content
      </a>
      <div className="topbar">
        <Link className="brand" href="/">
          <span className="brand-icon">
            <Camera size={22} strokeWidth={2.3} />
          </span>
          <span translate="no">photorange</span>
        </Link>
        <button
          type="button"
          className="help-button"
          onClick={() => help.current?.showModal()}
        >
          <CircleHelp size={17} /> How it works
        </button>
      </div>
      <dialog ref={help} aria-labelledby="help-title">
        <h2 id="help-title">How it works</h2>
        <p>
          Pick a layout and background, take or upload your photos, then
          download the print as a JPEG.
        </p>
        <p>
          For Split Duo, send your friend the guest link. Share four photos each
          and watch the strip fill in. Either person can download the finished
          print.
        </p>
        <p>
          Duo rooms are available for 24 hours. Solo photos stay on your device.
        </p>
        <form method="dialog">
          <button className="primary">Got it</button>
        </form>
      </dialog>
    </header>
  );
}

function Landing() {
  const [mode, setMode] = useState<Mode>("duo");
  const [choosing, setChoosing] = useState(false);
  const [background, setBackground] = useState<Background>("plain");
  const [artwork, setArtwork] = useState<string>();
  const [sceneBackground, setSceneBackground] = useState<Background | null>(
    null,
  );
  const [working, setWorking] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  async function enter() {
    if (mode !== "duo") {
      setWorking(true);
      return;
    }
    setError("");
    setCreating(true);
    try {
      const response = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          background,
          sceneBackground,
          artwork:
            background === "custom" || sceneBackground === "custom"
              ? artwork
              : undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      const destination = new URL(
        `/room/${data.id}#${data.hostToken}`,
        window.location.origin,
      );
      window.location.assign(destination.href);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "The room could not be created.",
      );
      setCreating(false);
    }
  }

  if (working && mode !== "duo")
    return (
      <SoloBooth
        key={mode}
        mode={mode}
        background={background}
        artwork={artwork}
        goBack={() => {
          setWorking(false);
          setChoosing(false);
        }}
      />
    );

  if (choosing)
    return (
      <BackgroundPicker
        mode={mode}
        background={background}
        artwork={artwork}
        onArtwork={setArtwork}
        sceneBackground={sceneBackground}
        onSceneChange={setSceneBackground}
        onChange={setBackground}
        onBack={() => {
          setError("");
          setChoosing(false);
        }}
        onStart={enter}
        creating={creating}
        error={error}
      />
    );

  return (
    <main className="shell landing" id="main-content" tabIndex={-1}>
      <div className="landing-copy">
        <header className="hero">
          <h1>
            Four poses.
            <br />
            One strip.
            <Flower2 className="hero-flower" aria-hidden="true" />
          </h1>
          <p>
            Share a photo booth with a friend from anywhere, or make a strip or
            grid on your own.
          </p>
        </header>
        <section className="mode-panel" aria-labelledby="mode-title">
          <h2 id="mode-title">Choose a layout</h2>
          <div className="mode-list" role="group" aria-label="Booth mode">
            {modes.map(({ id, icon: Icon }) => (
              <button
                className="mode-option"
                type="button"
                key={id}
                aria-pressed={id === mode}
                onClick={() => setMode(id)}
              >
                <span className="mode-icon">
                  <Icon size={22} />
                </span>
                <span className="mode-copy">
                  <strong>{layouts[id].name}</strong>
                  <span>{layouts[id].description}</span>
                </span>
                {id === mode && (
                  <Check className="mode-check" size={18} aria-hidden="true" />
                )}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="primary enter-button"
            onClick={() => setChoosing(true)}
          >
            <Images size={20} aria-hidden="true" /> Choose a background
          </button>
        </section>
      </div>
      <SamplePrint mode={mode} />
    </main>
  );
}

export function Booth({ roomId }: { roomId?: string }) {
  return (
    <>
      <BoothHeader />
      {roomId ? <RoomBooth id={roomId} /> : <Landing />}
    </>
  );
}
