import { Message } from '../models/chat-blocks';

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function exportChatAsPdf(messages: Message[]): void {
  if (messages.length === 0) return;

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    alert('Pop-up blocker is preventing export. Please enable pop-ups for this site.');
    return;
  }

  const today = new Date().toLocaleString();
  const rows = messages
    .map((m) => {
      // For wizard cards, collect blocks from all journey pages
      const allBlocks = (m.journeyPages?.length ?? 0) > 0
        ? (m.journeyPages ?? []).flatMap((page) => page.blocks || [])
        : (m.blocks || []);

      const text = escapeHtml(m.text).replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>');
      const receipts = allBlocks
        .filter((block: any) => block.type === 'success_receipt' && Array.isArray(block.receiptLines))
        .flatMap((block: any) => block.receiptLines)
        .map((line: any) => `<div class="receipt-line"><span>${escapeHtml(line.label)}</span><strong>${escapeHtml(line.value)}</strong></div>`)
        .join('');
      const links = allBlocks
        .filter((block: any) => block.actionLink?.url)
        .map((block: any) => `<p class="receipt-link">${escapeHtml(block.actionLink.label)}: ${escapeHtml(block.actionLink.url)}</p>`)
        .join('');
      return `
      <div class="msg ${m.sender}">
        <div class="meta">${m.sender === 'user' ? 'You' : 'Medvibes Assistant'}</div>
        <div class="content">${text}</div>
        ${receipts ? `<div class="receipt">${receipts}${links}</div>` : links}
      </div>
    `;
    })
    .join('');

  printWindow.document.write(`
      <html>
        <head>
          <title>Medvibes Chat Transcript</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; padding: 40px; color: #1e293b; background: #fff; }
            h1 { font-size: 20px; font-weight: bold; border-bottom: 2px solid #00a7c4; padding-bottom: 10px; margin-bottom: 20px; color: #007a93; }
            .date { font-size: 11px; color: #64748b; margin-top: -15px; margin-bottom: 30px; }
            .msg { margin-bottom: 20px; padding: 12px 16px; border-radius: 12px; max-width: 85%; line-height: 1.5; font-size: 14px; }
            .msg.user { background: #f1f5f9; margin-left: auto; border-top-right-radius: 2px; }
            .msg.bot { background: #e0f2fe; margin-right: auto; border-top-left-radius: 2px; }
            .meta { font-size: 10px; font-weight: bold; text-transform: uppercase; color: #64748b; margin-bottom: 4px; }
            strong { font-weight: 600; color: #0f172a; }
            .receipt { margin-top: 10px; padding: 8px 10px; border: 1px solid #bae6fd; border-radius: 8px; background: #f8fafc; }
            .receipt-line { display: flex; justify-content: space-between; gap: 16px; padding: 4px 0; border-bottom: 1px solid #e2e8f0; font-size: 12px; }
            .receipt-line:last-child { border-bottom: 0; }
            .receipt-line span { color: #64748b; }
            .receipt-link { margin: 8px 0 0; font-size: 11px; color: #0369a1; word-break: break-all; }
            @media print {
              body { padding: 0; }
              @page { size: auto; margin: 20mm; }
            }
          </style>
        </head>
        <body>
          <h1>Medvibes Assistant Chat Transcript</h1>
          <div class="date">Exported on: ${today}</div>
          <div class="messages">
            ${rows}
          </div>
          <script>
            window.onload = function() {
              window.print();
              setTimeout(() => window.close(), 500);
            }
          </script>
        </body>
      </html>
    `);
  printWindow.document.close();
}
