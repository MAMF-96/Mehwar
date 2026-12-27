import { ReactNode } from 'react';
import { Upload } from 'lucide-react';

interface HomeViewProps {
  /** People in the workspace and rows of the large databases */
  rows: number;
  onImport: () => void;
  /** The search box */
  children: ReactNode;
}

/** The first page: one box that searches everything. */
export function HomeView({ rows, onImport, children }: HomeViewProps) {
  return (
    <div className="max-w-3xl mx-auto pt-[10vh] space-y-6">
      <div className="text-center">
        <h1 className="text-4xl font-bold text-[#0f1f3d]">مِحور</h1>
        <p className="text-sm text-slate-600 mt-2">
          {rows > 0 ? `ابحث في ${rows.toLocaleString('en-US')} سجل` : 'لا توجد بيانات بعد. استورد قاعدة بيانات لتبدأ البحث.'}
        </p>
      </div>
      {children}
      {rows === 0 && (
        <div className="text-center">
          <button
            type="button"
            onClick={onImport}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0f1f3d] hover:bg-[#172d54] text-white text-sm font-semibold"
          >
            <Upload size={16} />
            استيراد قاعدة بيانات
          </button>
        </div>
      )}
    </div>
  );
}
