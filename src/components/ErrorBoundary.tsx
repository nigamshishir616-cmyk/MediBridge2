import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('MediBridge UI ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed && parsed.error) friendly = parsed.error;
      } catch {
        // plain error message
      }
      return (
        <div className="min-h-screen bg-[#F7F8F9] text-[#0F1B24] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#E2E7EB] rounded-2xl p-6 text-center space-y-4">
            <div className="mx-auto w-11 h-11 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h2 className="font-serif text-xl font-medium">Something interrupted this view</h2>
            <p className="text-sm text-[#52606D] break-words">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#0F5C4D] text-white text-sm font-medium hover:bg-[#0B463B] transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Reload MediBridge
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
