import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import { ImagePlus, Send, X } from 'lucide-react';
import type { ChatMessage } from '../../shared/types.ts';

interface ChatThreadProps {
  messages: ChatMessage[];
  viewerRole: 'player' | 'host';
  placeholder?: string;
  emptyText?: string;
  onSend: (text: string, imageDataUrl?: string) => void;
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxWidth = 520;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        let quality = 0.72;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > 200_000 && quality > 0.3) {
          quality -= 0.12;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        if (dataUrl.length > 215_000) {
          reject(new Error('Image is too large even after compression. Try a smaller screenshot.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function ChatThread({
  messages,
  viewerRole,
  placeholder = 'Type a message...',
  emptyText = 'No messages yet.',
  onSend,
}: ChatThreadProps) {
  const [text, setText] = useState('');
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setImageError('Please select an image file.');
      return;
    }
    setImageError(null);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setPendingImage(dataUrl);
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Could not attach image.');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = text.trim();
    if (!cleaned && !pendingImage) return;
    onSend(cleaned, pendingImage ?? undefined);
    setText('');
    setPendingImage(null);
    setImageError(null);
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {messages.length === 0 ? (
          <div className="flex h-full min-h-[160px] items-center justify-center text-center text-sm text-slate-500">
            {emptyText}
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.sender === viewerRole;
            const showHostAutoLabel = viewerRole === 'host' && msg.sender === 'host' && Boolean(msg.autoReply);
            return (
              <div key={msg.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                <span className="mb-1 text-[11px] font-medium text-slate-500">
                  {isMine ? 'You' : msg.senderName}
                  {showHostAutoLabel ? ' (auto)' : ''} ·{' '}
                  {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
                <div
                  className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    isMine
                      ? 'rounded-tr-sm bg-slate-900 text-white'
                      : 'rounded-tl-sm border border-slate-200 bg-slate-50 text-slate-900'
                  }`}
                >
                  {msg.imageDataUrl && (
                    <button
                      type="button"
                      onClick={() => setPreviewUrl(msg.imageDataUrl ?? null)}
                      className="mb-2 block overflow-hidden rounded-lg border border-black/10 cursor-pointer"
                    >
                      <img
                        src={msg.imageDataUrl}
                        alt="Attached payment screenshot"
                        className="max-h-56 w-auto object-contain"
                      />
                    </button>
                  )}
                  {msg.text && <p className="whitespace-pre-wrap break-words">{msg.text}</p>}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {imageError && (
        <div className="mx-4 mb-2 rounded-lg bg-red-50 px-3 py-1.5 text-xs text-red-700">
          {imageError}
        </div>
      )}

      {pendingImage && (
        <div className="mx-4 mb-2 flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2">
          <img
            src={pendingImage}
            alt="Screenshot ready to send"
            className="h-12 w-12 rounded-lg object-cover"
          />
          <span className="flex-1 text-xs font-medium text-slate-700">Screenshot attached</span>
          <button
            type="button"
            onClick={() => setPendingImage(null)}
            aria-label="Remove attached image"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex shrink-0 items-center gap-2 border-t border-slate-200 bg-white px-3 py-3">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          aria-label="Attach screenshot image"
          title="Attach payment screenshot"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
        >
          <ImagePlus className="h-4 w-4" />
        </button>
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder}
          maxLength={600}
          className="h-10 flex-1 rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
        />
        <button
          type="submit"
          disabled={!text.trim() && !pendingImage}
          aria-label="Send message"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white transition-colors hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 cursor-pointer"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>

      {previewUrl && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/80 p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <div className="relative max-h-[90vh] max-w-2xl overflow-hidden rounded-2xl bg-white p-2">
            <button
              type="button"
              onClick={() => setPreviewUrl(null)}
              aria-label="Close image preview"
              className="absolute right-3 top-3 rounded-lg bg-slate-900/80 p-1.5 text-white hover:bg-slate-900 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
            <img src={previewUrl} alt="Full screenshot preview" className="max-h-[82vh] w-auto rounded-xl object-contain" />
          </div>
        </div>
      )}
    </div>
  );
}
