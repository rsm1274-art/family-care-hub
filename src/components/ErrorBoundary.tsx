import React from 'react';

/** Shows a reload option instead of a blank page if rendering fails. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('Render failed', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="min-h-dvh flex flex-col items-center justify-center gap-4 p-6 bg-primary text-mainText text-center">
        <h1 className="text-xl font-bold">Something went wrong</h1>
        <p className="text-mutedText max-w-sm">Your saved records are still on this device. Reload the app to continue.</p>
        <button onClick={() => window.location.reload()} className="bg-accent text-white font-bold px-6 py-3 rounded-lg">
          Reload
        </button>
      </div>
    );
  }
}
