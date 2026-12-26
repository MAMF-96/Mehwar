import { Component, ReactNode } from 'react';

/** Without this, one bad record would leave a white page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div dir="rtl" role="alert" className="min-h-screen flex items-center justify-center p-6 bg-[#f8fafc]">
        <div className="max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-3 text-sm text-slate-700">
          <h1 className="text-lg font-bold text-[#0f1f3d]">حدث خطأ غير متوقع</h1>
          <p>بياناتك المحفوظة لم تُحذف. أعد التحميل ثم سجّل الدخول مرة أخرى.</p>
          <p dir="ltr" className="text-xs font-mono text-slate-500 break-words">
            {this.state.error.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-lg bg-[#0f1f3d] text-white text-xs font-bold"
          >
            إعادة التحميل
          </button>
        </div>
      </div>
    );
  }
}
