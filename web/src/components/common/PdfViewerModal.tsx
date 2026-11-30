import React from 'react';
import { X, ExternalLink, Download, FileText } from 'lucide-react';
import { api } from '../../api/client.js';

interface PdfViewerModalProps {
  docId: string | null;
  filename: string;
  customUrl?: string | null;
  onClose: () => void;
}

export const PdfViewerModal: React.FC<PdfViewerModalProps> = ({ docId, filename, customUrl, onClose }) => {
  if (!docId && !customUrl) return null;
  const pdfUrl = customUrl || (docId ? api.getPdfUrl(docId) : '');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 sm:p-6">
      <div className="relative w-full max-w-5xl h-[90vh] bg-white rounded shadow-xl flex flex-col overflow-hidden border border-slate-300">
        {/* Topbar */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 rounded bg-slate-200 text-slate-800">
              <FileText className="w-4 h-4" />
            </div>
            <div className="truncate">
              <h3 className="text-xs font-bold text-slate-900 font-mono truncate">{filename}</h3>
              <p className="text-[11px] text-slate-500">Inspeção de documento PDF</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={pdfUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-semibold text-slate-700 hover:text-slate-900 bg-white border border-slate-300 hover:bg-slate-100 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Nova guia</span>
            </a>
            <a
              href={pdfUrl}
              download={filename}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-[#0A0F0E] text-white hover:bg-slate-800 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Baixar PDF</span>
            </a>
            <button
              onClick={onClose}
              className="p-1 text-slate-500 hover:text-slate-800 hover:bg-slate-200 rounded transition-colors ml-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* PDF Frame */}
        <div className="flex-1 w-full bg-slate-100 p-2">
          <iframe
            src={`${pdfUrl}#toolbar=1&view=FitH`}
            title={filename}
            className="w-full h-full rounded border border-slate-300 bg-white"
          />
        </div>
      </div>
    </div>
  );
};
