'use client';

import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';

type Status = 'pending' | 'running' | 'passed' | 'skipped' | 'failed';
type Result = { id: string; title: string; status: Status; detail: string; duration?: number };
type Step = { id: string; title: string; category: string; description: string };

const STEPS: Step[] = [
  { id: 'device', title: 'Device overview', category: 'Device', description: 'Identify your device type, screen size, touch support and browser.' },
  { id: 'keyboard', title: 'Keyboard test', category: 'Input', description: 'Press several different keys so we can confirm keyboard input is reaching the browser.' },
  { id: 'mouse', title: 'Mouse test', category: 'Input', description: 'Move, click and scroll with your mouse. Touch-only phones can skip this test.' },
  { id: 'touch', title: 'Touchscreen test', category: 'Input', description: 'Touch the test area. This is automatically optional on devices without touch input.' },
  { id: 'display', title: 'Display check', category: 'Display', description: 'Cycle through clean display patterns and confirm the screen looks normal.' },
  { id: 'network', title: 'Network response test', category: 'Network', description: 'Measure a browser request round-trip to this site.' },
  { id: 'speaker', title: 'Speaker test', category: 'Audio', description: 'Play a short test tone and confirm that you can hear it.' },
  { id: 'microphone', title: 'Microphone test', category: 'Audio', description: 'Request microphone permission and confirm that an input device is available.' },
  { id: 'camera', title: 'Camera test', category: 'Camera', description: 'Request camera permission and confirm that a camera is available.' },
];

const initialResults = (): Result[] => STEPS.map((s) => ({ id: s.id, title: s.title, status: 'pending', detail: 'Not tested' }));

export default function DeviceTestSeriesPage() {
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Result[]>(initialResults);
  const [running, setRunning] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [deviceInfo, setDeviceInfo] = useState({ mobile: false, touch: false, browser: 'Unknown', os: 'Unknown', width: 0, height: 0 });
  const [keyCount, setKeyCount] = useState(0);
  const [mouseEvents, setMouseEvents] = useState({ move: false, click: false, wheel: false });
  const [touchSeen, setTouchSeen] = useState(false);
  const [displayPattern, setDisplayPattern] = useState(0);
  const [networkMs, setNetworkMs] = useState<number | null>(null);

  const step = STEPS[index];
  const completed = results.filter((r) => r.status === 'passed' || r.status === 'skipped').length;
  const allDone = results.every((r) => r.status !== 'pending' && r.status !== 'running');

  useEffect(() => {
    const ua = navigator.userAgent;
    const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
    const touch = navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
    const browser = /Edg\//.test(ua) ? 'Microsoft Edge' : /Chrome\//.test(ua) ? 'Google Chrome' : /Firefox\//.test(ua) ? 'Mozilla Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Other';
    const os = /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'macOS' : /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iOS/iPadOS' : /Linux/i.test(ua) ? 'Linux' : 'Other';
    setDeviceInfo({ mobile, touch, browser, os, width: window.innerWidth, height: window.innerHeight });
  }, []);

  useEffect(() => {
    if (!running || step.id !== 'keyboard') return;
    const onKey = () => setKeyCount((n) => Math.min(12, n + 1));
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [running, step.id]);

  useEffect(() => {
    if (!running || step.id !== 'mouse') return;
    const onMove = () => setMouseEvents((v) => ({ ...v, move: true }));
    const onClick = () => setMouseEvents((v) => ({ ...v, click: true }));
    const onWheel = () => setMouseEvents((v) => ({ ...v, wheel: true }));
    window.addEventListener('mousemove', onMove); window.addEventListener('click', onClick); window.addEventListener('wheel', onWheel);
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('click', onClick); window.removeEventListener('wheel', onWheel); };
  }, [running, step.id]);

  useEffect(() => {
    if (!running || step.id !== 'touch') return;
    const onTouch = () => setTouchSeen(true);
    window.addEventListener('touchstart', onTouch, { passive: true });
    return () => window.removeEventListener('touchstart', onTouch);
  }, [running, step.id]);

  const mark = (status: Status, detail: string) => {
    setResults((old) => old.map((r, i) => i === index ? { ...r, status, detail, duration: startedAt ? Math.round((Date.now() - startedAt) / 1000) : undefined } : r));
    setRunning(false);
  };
  const skip = (reason = 'Skipped by user') => mark('skipped', reason);
  const startStep = () => {
    setRunning(true); setStartedAt(Date.now());
    if (step.id === 'device') mark('passed', `${deviceInfo.mobile ? 'Mobile' : 'Desktop/Laptop'} · ${deviceInfo.os} · ${deviceInfo.browser} · ${deviceInfo.width}×${deviceInfo.height}${deviceInfo.touch ? ' · Touch capable' : ''}`);
  };
  const runNetwork = async () => {
    setRunning(true); const started = performance.now();
    try { await fetch(`${window.location.origin}/?device-test=${Date.now()}`, { cache: 'no-store' }); const ms = Math.round(performance.now() - started); setNetworkMs(ms); mark('passed', `${ms} ms browser round-trip`); }
    catch { mark('failed', 'The browser could not complete a request to this site.'); }
  };
  const requestMedia = async (kind: 'microphone' | 'camera') => {
    setRunning(true);
    if (!navigator.mediaDevices?.getUserMedia) { mark('failed', 'Media access is not supported by this browser.'); return; }
    try { const stream = await navigator.mediaDevices.getUserMedia(kind === 'microphone' ? { audio: true } : { video: true }); stream.getTracks().forEach((t) => t.stop()); mark('passed', `${kind === 'microphone' ? 'Microphone' : 'Camera'} permission granted and device detected.`); }
    catch { mark('failed', `${kind === 'microphone' ? 'Microphone' : 'Camera'} permission was denied or no device was available.`); }
  };
  const playTone = () => {
    try { const ctx = new AudioContext(); const osc = ctx.createOscillator(); const gain = ctx.createGain(); osc.frequency.value = 660; gain.gain.value = 0.06; osc.connect(gain).connect(ctx.destination); osc.start(); osc.stop(ctx.currentTime + 0.45); setTimeout(() => ctx.close(), 650); } catch { /* browser blocked audio */ }
  };
  const displayPassed = () => mark('passed', 'User confirmed the display patterns look normal.');
  const canAutoSkip = useMemo(() => {
    if (step.id === 'mouse' && deviceInfo.mobile && deviceInfo.touch) return 'Touch-first mobile device detected — mouse test can be skipped.';
    if (step.id === 'touch' && !deviceInfo.touch) return 'No touch input detected — touchscreen test can be skipped.';
    return null;
  }, [step.id, deviceInfo.mobile, deviceInfo.touch]);
  const next = () => { setKeyCount(0); setMouseEvents({ move: false, click: false, wheel: false }); setTouchSeen(false); setDisplayPattern(0); setNetworkMs(null); setIndex((i) => Math.min(i + 1, STEPS.length - 1)); setRunning(false); };

  const finishAndPdf = () => {
    const doc = new jsPDF(); const now = new Date().toLocaleString();
    doc.setFontSize(20); doc.text('TestWizard — Full Device Test', 16, 20);
    doc.setFontSize(10); doc.text(`Generated: ${now}`, 16, 28); doc.text(`Device: ${deviceInfo.mobile ? 'Mobile' : 'Laptop/Desktop'} · ${deviceInfo.os} · ${deviceInfo.browser}`, 16, 35); doc.text(`Screen: ${deviceInfo.width} × ${deviceInfo.height} · Touch: ${deviceInfo.touch ? 'Yes' : 'No'}`, 16, 42);
    let y = 54;
    results.forEach((r, i) => { if (y > 270) { doc.addPage(); y = 20; } const label = r.status === 'passed' ? 'PASS' : r.status === 'skipped' ? 'SKIP' : r.status.toUpperCase(); doc.setFontSize(12); doc.text(`${i + 1}. ${r.title} — ${label}`, 16, y); doc.setFontSize(9); const lines = doc.splitTextToSize(r.detail, 175); doc.text(lines, 20, y + 6); y += 14 + lines.length * 4; });
    if (y > 270) { doc.addPage(); y = 20; } doc.setFontSize(10); doc.text('This report records browser-side checks performed during this session.', 16, y); doc.save(`testwizard-device-report-${new Date().toISOString().slice(0, 10)}.pdf`);
  };
  const statusPill = (status: Status) => status === 'passed' ? 'PASS' : status === 'skipped' ? 'SKIP' : status === 'failed' ? 'FAIL' : status === 'running' ? 'RUNNING' : 'PENDING';

  return <main className="min-h-screen bg-background"><Header /><section className="relative overflow-hidden border-b border-border"><div className="pointer-events-none absolute inset-0 tw-hero-glow" /><div className="relative mx-auto max-w-[1180px] px-5 py-12 lg:px-8 lg:py-16">
    <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between"><div><span className="text-[11px] font-bold uppercase tracking-[0.2em] text-primary">Full Device Test</span><h1 className="mt-3 text-4xl font-extrabold tracking-tight text-foreground sm:text-5xl">Test your device <span className="text-primary">one step at a time.</span></h1><p className="mt-4 max-w-2xl text-base leading-7 text-foreground/60">A guided laptop/mobile check. Tests run in your browser, unsupported hardware can be skipped, and every result is combined into one PDF report.</p></div><div className="rounded-2xl border border-border bg-card px-5 py-4 text-sm"><div className="text-foreground/45">Progress</div><div className="mt-1 text-2xl font-bold text-primary">{completed}/{STEPS.length}</div></div></div>
    <div className="mt-10 grid gap-8 lg:grid-cols-[250px_1fr]"><aside className="rounded-3xl border border-border bg-card p-3">{STEPS.map((s, i) => { const r = results[i]; return <button key={s.id} onClick={() => { if (r.status !== 'pending') setIndex(i); }} disabled={r.status === 'pending'} className={`w-full rounded-2xl px-3 py-3 text-left transition ${i === index ? 'bg-primary/10 text-primary' : 'text-foreground/60'} ${r.status === 'pending' ? 'cursor-default opacity-55' : 'hover:bg-foreground/5'}`}><div className="flex items-center gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border text-xs font-bold">{r.status === 'passed' ? '✓' : r.status === 'skipped' ? '–' : i + 1}</span><span className="text-sm font-semibold">{s.title}</span></div></button>; })}</aside>
      <div className="rounded-3xl border border-border bg-card p-6 shadow-2xl sm:p-8"><div className="flex items-center justify-between gap-4"><span className="rounded-full border border-border px-3 py-1 text-xs font-bold uppercase tracking-wider text-foreground/45">{step.category}</span><span className="text-xs font-bold text-foreground/40">Step {index + 1} of {STEPS.length}</span></div><h2 className="mt-5 text-3xl font-bold text-foreground">{step.title}</h2><p className="mt-3 max-w-2xl leading-7 text-foreground/60">{step.description}</p>
        {step.id === 'device' && <div className="mt-7 grid gap-3 sm:grid-cols-2"><Info label="Device" value={deviceInfo.mobile ? 'Mobile / tablet' : 'Laptop / desktop'} /><Info label="Operating system" value={deviceInfo.os} /><Info label="Browser" value={deviceInfo.browser} /><Info label="Viewport" value={`${deviceInfo.width} × ${deviceInfo.height}`} /><Info label="Touch" value={deviceInfo.touch ? 'Supported' : 'Not detected'} /></div>}
        {step.id === 'keyboard' && <div className="mt-7 rounded-2xl border border-border bg-background p-8 text-center"><div className="text-5xl font-black text-primary">{keyCount}</div><p className="mt-2 text-sm text-foreground/50">key events detected · press at least 5 keys</p></div>}
        {step.id === 'mouse' && <div className="mt-7 rounded-2xl border border-border bg-background p-8 text-center"><div className="grid gap-3 sm:grid-cols-3">{[['move','Move'],['click','Click'],['wheel','Scroll']].map(([k,l]) => <div key={k} className={`rounded-2xl border p-5 ${mouseEvents[k as keyof typeof mouseEvents] ? 'border-primary bg-primary/10 text-primary' : 'border-border text-foreground/50'}`}><div className="text-2xl">{mouseEvents[k as keyof typeof mouseEvents] ? '✓' : '○'}</div><div className="mt-2 font-semibold">{l}</div></div>)}</div></div>}
        {step.id === 'touch' && <div onTouchStart={() => setTouchSeen(true)} className="mt-7 flex min-h-44 items-center justify-center rounded-2xl border-2 border-dashed border-primary/40 bg-primary/5 text-center"><div><div className="text-4xl">{touchSeen ? '✓' : '☝'}</div><div className="mt-2 font-semibold text-foreground">{touchSeen ? 'Touch detected' : 'Touch this area'}</div></div></div>}
        {step.id === 'display' && <div className="mt-7 rounded-2xl border border-border p-4"><div className={`flex min-h-52 items-center justify-center rounded-xl ${displayPattern === 0 ? 'bg-white text-black' : displayPattern === 1 ? 'bg-black text-white' : 'bg-primary text-black'}`}><span className="text-lg font-bold">Pattern {displayPattern + 1} / 3</span></div><div className="mt-4"><button onClick={() => setDisplayPattern((p) => (p + 1) % 3)} className="rounded-xl border border-border px-4 py-2 text-sm font-semibold">Next pattern</button></div></div>}
        {step.id === 'network' && <div className="mt-7 rounded-2xl border border-border bg-background p-8 text-center"><div className="font-mono text-5xl font-bold text-primary">{networkMs ?? '—'}{networkMs ? ' ms' : ''}</div><p className="mt-2 text-sm text-foreground/50">Browser request round-trip</p></div>}
        {step.id === 'speaker' && <div className="mt-7 rounded-2xl border border-border bg-background p-8 text-center"><button onClick={playTone} className="rounded-full bg-primary px-7 py-4 font-bold text-black">🔊 Play test tone</button><p className="mt-4 text-sm text-foreground/50">If you hear the tone clearly, choose Pass below.</p></div>}
        {(step.id === 'microphone' || step.id === 'camera') && <div className="mt-7 rounded-2xl border border-border bg-background p-8 text-center"><div className="text-5xl">{step.id === 'microphone' ? '🎙️' : '📷'}</div><p className="mt-3 text-sm text-foreground/50">The browser will ask for permission. We do not upload or store the media.</p></div>}
        {canAutoSkip && <div className="mt-5 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-primary">{canAutoSkip}</div>}
        <div className="mt-8 flex flex-wrap gap-3">
          {!running && results[index].status === 'pending' && !['network','microphone','camera'].includes(step.id) && <button onClick={startStep} className="rounded-xl bg-primary px-6 py-3 font-bold text-black transition hover:brightness-110">Start / Detect</button>}
          {!running && results[index].status === 'pending' && step.id === 'network' && <button onClick={runNetwork} className="rounded-xl bg-primary px-6 py-3 font-bold text-black">Run network test</button>}
          {!running && results[index].status === 'pending' && step.id === 'microphone' && <button onClick={() => requestMedia('microphone')} className="rounded-xl bg-primary px-6 py-3 font-bold text-black">Check microphone</button>}
          {!running && results[index].status === 'pending' && step.id === 'camera' && <button onClick={() => requestMedia('camera')} className="rounded-xl bg-primary px-6 py-3 font-bold text-black">Check camera</button>}
          {running && step.id === 'keyboard' && keyCount >= 5 && <button onClick={() => mark('passed', `${keyCount} key events detected.`)} className="rounded-xl bg-primary px-6 py-3 font-bold text-black">Pass keyboard</button>}
          {running && step.id === 'mouse' && mouseEvents.move && mouseEvents.click && mouseEvents.wheel && <button onClick={() => mark('passed', 'Mouse movement, click and scroll detected.')} className="rounded-xl bg-primary px-6 py-3 font-bold text-black">Pass mouse</button>}
          {running && step.id === 'touch' && touchSeen && <button onClick={() => mark('passed', 'Touch input detected.')} className="rounded-xl bg-primary px-6 py-3 font-bold text-black">Pass touchscreen</button>}
          {running && step.id === 'display' && <button onClick={displayPassed} className="rounded-xl bg-primary px-6 py-3 font-bold text-black">Display looks good</button>}
          {running && step.id === 'speaker' && <><button onClick={() => mark('passed', 'User confirmed the test tone was audible.')} className="rounded-xl bg-primary px-6 py-3 font-bold text-black">I can hear it — Pass</button><button onClick={() => mark('failed', 'User reported that the test tone was not audible.')} className="rounded-xl border border-border px-6 py-3 font-semibold">No sound — Fail</button></>}
          {results[index].status === 'pending' && <button onClick={() => skip(canAutoSkip || 'Skipped by user')} className="rounded-xl border border-border px-6 py-3 font-semibold text-foreground/70 hover:border-primary/40 hover:text-foreground">Skip</button>}
          {results[index].status !== 'pending' && index < STEPS.length - 1 && <button onClick={next} className="rounded-xl bg-primary px-6 py-3 font-bold text-black">Next test →</button>}
          {results[index].status !== 'pending' && index === STEPS.length - 1 && <button onClick={finishAndPdf} className="rounded-xl bg-primary px-6 py-3 font-bold text-black">Download complete PDF report</button>}
        </div>
        {results[index].status !== 'pending' && <div className="mt-6 rounded-xl border border-border bg-background px-4 py-3 text-sm"><span className="font-bold text-primary">{statusPill(results[index].status)}</span><span className="ml-3 text-foreground/60">{results[index].detail}</span></div>}
      </div></div>
    {allDone && <div className="mt-8 rounded-3xl border border-primary/30 bg-primary/5 p-6 text-center"><h2 className="text-2xl font-bold">All tests completed.</h2><p className="mt-2 text-foreground/55">Your pass, fail and skipped results are ready to combine into one report.</p><button onClick={finishAndPdf} className="mt-5 rounded-xl bg-primary px-7 py-3 font-bold text-black">Download PDF report</button></div>}
  </div></section><Footer /></main>;
}

function Info({ label, value }: { label: string; value: string }) { return <div className="rounded-2xl border border-border bg-background p-4"><div className="text-xs uppercase tracking-wider text-foreground/40">{label}</div><div className="mt-1 font-semibold text-foreground">{value || 'Detecting…'}</div></div>; }
