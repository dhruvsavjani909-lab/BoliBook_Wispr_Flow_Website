const initialEntries = [
  { id: 1, title: "Morning snacks & chai", subtitle: "Counter sale · Cash", kind: "sale", amount: 2450, time: "10:42 AM" },
  { id: 2, title: "Fresh produce restock", subtitle: "Shreeji Wholesale", kind: "purchase", amount: 1800, time: "10:15 AM" },
  { id: 3, title: "Udhari for Rameshbhai", subtitle: "Customer credit · Ramesh Patel", kind: "credit", amount: 300, time: "9:58 AM" },
  { id: 4, title: "Milk & dairy sales", subtitle: "Counter sale · Cash", kind: "sale", amount: 3260, time: "9:32 AM" },
  { id: 5, title: "Delivery auto fare", subtitle: "Shop expense", kind: "expense", amount: 250, time: "9:10 AM" }
];
const storedEntries = localStorage.getItem("bolibook.entries");
let entries = storedEntries ? JSON.parse(storedEntries) : initialEntries;
let pending = null;
let recognition = null;
let toastTimer;

const money = (n) => "₹" + Number(n).toLocaleString("en-IN");
const labels = { sale: "Sale", purchase: "Purchase", expense: "Expense", credit: "Credit given", collection: "Credit received" };
const symbols = { sale: "↗", purchase: "↙", expense: "−", credit: "◷", collection: "✓" };

function render() {
  const rows = document.getElementById("transactionRows");
  rows.innerHTML = entries.slice(0, 6).map((entry) => `
    <tr>
      <td><div class="entry-name"><span class="entry-avatar ${entry.kind}">${symbols[entry.kind] || "•"}</span><div><div class="entry-title">${escapeHtml(entry.title)}</div><div class="entry-subtitle">${escapeHtml(entry.subtitle || labels[entry.kind])}</div></div></div></td>
      <td><span class="type-badge ${entry.kind}">${labels[entry.kind] || "Entry"}</span></td>
      <td class="amount ${["purchase", "expense"].includes(entry.kind) ? "negative" : ""}">${["purchase", "expense"].includes(entry.kind) ? "−" : "+"}${money(entry.amount)}</td>
      <td class="time">${escapeHtml(entry.time || "Just now")}</td><td><button class="row-menu" aria-label="Entry options">···</button></td>
    </tr>`).join("");
  document.getElementById("emptyState").hidden = entries.length !== 0;
  const totals = entries.reduce((a, e) => { a[e.kind] = (a[e.kind] || 0) + Number(e.amount); return a; }, {});
  document.getElementById("salesValue").textContent = money(totals.sale || 0);
  document.getElementById("purchaseValue").textContent = money(totals.purchase || 0);
  document.getElementById("expenseValue").textContent = money(totals.expense || 0);
  document.getElementById("creditValue").textContent = money(totals.credit || 0);
  localStorage.setItem("bolibook.entries", JSON.stringify(entries));
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function parseAmount(text) {
  const normalized = text.toLowerCase().replace(/,/g, "");
  const match = normalized.match(/(?:₹|rs\.?\s*|rupees?\s*)?(\d+(?:\.\d+)?)\s*(k|thousand|lakh|lac)?/i);
  if (!match) return null;
  const multiplier = /^(k|thousand)$/i.test(match[2] || "") ? 1000 : /^(lakh|lac)$/i.test(match[2] || "") ? 100000 : 1;
  return Math.round(Number(match[1]) * multiplier);
}

function parseEntry(text) {
  const normalized = text.toLowerCase();
  const amount = parseAmount(text);
  let kind = "sale";
  if (/udhaar|credit|lend|gave.*(?:to|on)|khata|jama to/i.test(normalized)) kind = "credit";
  else if (/purchase|bought|buy|restock|maal kharid|samaan kharid|kharida|supplier/i.test(normalized)) kind = "purchase";
  else if (/expense|spent|fare|bill|rent|bijli|petrol|kharch/i.test(normalized)) kind = "expense";
  else if (/received.*(?:back|payment)|collected|paid back|recovered/i.test(normalized)) kind = "collection";
  const customerMatch = text.match(/(?:to|for|from|ko|ne|paas)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/i);
  let title = ({ sale: "Shop sales", purchase: "Shop purchase", expense: "Shop expense", credit: "Customer credit", collection: "Credit received" })[kind];
  const person = customerMatch?.[1]?.trim() || "";
  if (person && ["credit", "collection"].includes(kind)) title = kind === "credit" ? `Udhari for ${person}` : `Payment from ${person}`;
  const detail = kind === "sale" ? "Counter sale · Cash" : kind === "purchase" ? (person ? `Supplier · ${person}` : "Stock purchase") : kind === "expense" ? "Shop expense" : kind === "credit" ? `Customer credit${person ? ` · ${person}` : ""}` : `Credit received${person ? ` · ${person}` : ""}`;
  return { id: Date.now(), title, subtitle: detail, kind, amount: amount || 0, time: new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }), raw: text, needsAmount: !amount };
}

function review(text) {
  if (!text.trim()) return;
  pending = parseEntry(text.trim());
  document.getElementById("heardText").textContent = `“${text.trim()}”`;
  document.getElementById("parsedType").textContent = labels[pending.kind];
  document.getElementById("parsedAmount").textContent = pending.amount ? money(pending.amount) : "Amount needed";
  document.getElementById("parsedTypeIcon").textContent = symbols[pending.kind];
  document.getElementById("parsedDetails").textContent = pending.subtitle;
  document.getElementById("parsedCustomer").textContent = pending.kind === "credit" || pending.kind === "collection" ? (pending.title.replace(/^(Udhari for |Payment from )/, "") || "Not detected") : "—";
  document.getElementById("reviewNote").textContent = pending.needsAmount ? "I couldn't find an amount. Edit your words and include one, for example: 500 rupees." : "Check the details before saving to your books.";
  document.getElementById("saveEntry").disabled = pending.needsAmount;
  document.getElementById("saveEntry").style.opacity = pending.needsAmount ? ".55" : "1";
  document.getElementById("reviewModal").hidden = false;
}

function closeReview() { document.getElementById("reviewModal").hidden = true; }
function showToast(text) {
  const toast = document.getElementById("toast");
  document.getElementById("toastText").textContent = text;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2900);
}

function savePending() {
  if (!pending || pending.needsAmount) return;
  entries.unshift(pending);
  const saved = pending;
  pending = null;
  closeReview();
  render();
  showToast(`${labels[saved.kind]} · ${money(saved.amount)} added to today's books.`);
  document.getElementById("entryInput").value = "";
  const prompt = document.getElementById("voicePrompt");
  prompt.textContent = "Entry saved. What else happened?";
  setTimeout(() => { if (!recognition) prompt.textContent = "Tap to speak your entry"; }, 2600);
}

function startListening() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const prompt = document.getElementById("voicePrompt");
  if (!SpeechRecognition) {
    prompt.textContent = "Voice input isn't available here. Type below or use Wispr Flow.";
    return;
  }
  recognition = new SpeechRecognition();
  recognition.lang = document.getElementById("languageSelect").value;
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  recognition.onstart = () => { document.getElementById("micButton").classList.add("listening"); prompt.textContent = "Listening… speak naturally"; };
  recognition.onresult = (event) => { const said = event.results[0][0].transcript; document.getElementById("entryInput").value = said; prompt.textContent = "Got it. Check what I heard."; review(said); };
  recognition.onerror = (event) => { prompt.textContent = event.error === "not-allowed" ? "Allow microphone access, then try again." : "Couldn't catch that. Try again or type it below."; };
  recognition.onend = () => { document.getElementById("micButton").classList.remove("listening"); recognition = null; };
  recognition.start();
}

document.getElementById("entryForm").addEventListener("submit", (event) => { event.preventDefault(); review(document.getElementById("entryInput").value); });
document.getElementById("micButton").addEventListener("click", startListening);
document.getElementById("addTop").addEventListener("click", () => { document.getElementById("entryInput").focus(); document.getElementById("entryInput").scrollIntoView({ behavior: "smooth", block: "center" }); });
document.getElementById("examplePhrase").addEventListener("click", () => { const phrase = "Aaj 2,000 ki sales hui"; document.getElementById("entryInput").value = phrase; review(phrase); });
document.getElementById("closeModal").addEventListener("click", closeReview);
document.getElementById("editEntry").addEventListener("click", () => { closeReview(); document.getElementById("entryInput").focus(); document.getElementById("entryInput").select(); });
document.getElementById("saveEntry").addEventListener("click", savePending);
document.getElementById("reviewModal").addEventListener("click", (event) => { if (event.target.id === "reviewModal") closeReview(); });
document.getElementById("askButton").addEventListener("click", () => { const question = "How much did I sell today?"; showToast(`Today's sales total ${document.getElementById("salesValue").textContent}.`); if ("speechSynthesis" in window) { window.speechSynthesis.cancel(); window.speechSynthesis.speak(new SpeechSynthesisUtterance(`Today's sales total ${document.getElementById("salesValue").textContent.replace("₹", "rupees ")}`)); } });
document.getElementById("seeAll").addEventListener("click", () => showToast(`${entries.length} entries shown for today.`));
document.getElementById("todayLabel").textContent = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(new Date());
render();
