const fillButton = document.getElementById("fill");
const inspectButton = document.getElementById("inspect");
const statusEl = document.getElementById("status");
const copyButton = document.getElementById("copy");
let lastReport = "";

async function run(mode) {
	fillButton.disabled = inspectButton.disabled = true;
	copyButton.hidden = true;
	statusEl.textContent = mode === "inspect" ? "Đang kiểm tra…" : "Đang điền…";
	try {
		const [tab] = await chrome.tabs.query({
			active: true,
			currentWindow: true,
		});
		if (
			!tab?.id ||
			!/^https:\/\/khaosat\.hcmue\.edu\.vn\//i.test(tab.url || "")
		) {
			throw Error("Hãy mở trang khảo sát HCMUE trước.");
		}
		const frames = await chrome.scripting.executeScript({
			target: { tabId: tab.id, allFrames: true },
			func: surveyWork,
			args: [mode],
		});
		const reports = frames.map((f) => f.result).filter(Boolean);
		if (!reports.length) throw Error("Không truy cập được biểu mẫu.");
		const sum = (key) => reports.reduce((n, r) => n + (r[key] || 0), 0);
		lastReport = [
			"HCMUE Survey Autofill v1.2 — " +
				(mode === "fill" ? "kết quả" : "chẩn đoán"),
			"Frame: " + reports.length,
			"Radio HTML: " + sum("radios"),
			"Nhóm câu hỏi radio: " + sum("groups"),
			"Nhóm đã click: " + sum("clicked"),
			"Nhóm còn checked sau khi điền: " + sum("checkedGroups"),
			"Textarea: " + sum("textareas"),
			"Ô văn bản khác có thể là phần ý kiến: " + sum("textInputs"),
			'Ô đã nhập "không": ' + sum("filledText"),
			"Radio chưa phân nhóm: " + sum("ungrouped"),
			...reports.flatMap((r, i) => [
				"--- Frame " + (i + 1) + " ---",
				...r.notes,
				...r.examples,
			]),
		].join("\n");
		statusEl.textContent =
			lastReport +
			(mode === "fill"
				? "\n\nKiểm tra kỹ các lựa chọn trước khi nhấn Gửi."
				: "");
		copyButton.hidden = false;
	} catch (e) {
		statusEl.textContent = "Lỗi: " + (e.message || String(e));
	} finally {
		fillButton.disabled = inspectButton.disabled = false;
	}
}
fillButton.addEventListener("click", () => run("fill"));
inspectButton.addEventListener("click", () => run("inspect"));
copyButton.addEventListener("click", async () => {
	try {
		await navigator.clipboard.writeText(lastReport);
	} catch {
		statusEl.textContent = lastReport;
	}
});

async function surveyWork(mode) {
	const result = {
		radios: 0,
		groups: 0,
		clicked: 0,
		checkedGroups: 0,
		textareas: 0,
		textInputs: 0,
		filledText: 0,
		ungrouped: 0,
		notes: [],
		examples: [],
	};
	const fill = mode === "fill";
	const roots = [];
	function traverse(root) {
		roots.push(root);
		for (const el of root.querySelectorAll("*"))
			if (el.shadowRoot) traverse(el.shadowRoot);
	}
	traverse(document);
	const all = (selector) =>
		roots.flatMap((r) => Array.from(r.querySelectorAll(selector)));
	const usable = (el) => {
		if (!el || el.disabled || el.readOnly || el.closest("[inert], [disabled]"))
			return false;
		// MUI input itself can be visually transparent but its outer label is visible.
		const carrier = el.closest(".MuiFormControlLabel-root, label") || el;
		if (!carrier.getClientRects().length) return false;
		const s = getComputedStyle(carrier);
		return s.visibility !== "hidden" && s.display !== "none";
	};
	const setText = (el) => {
		const proto =
			el.tagName === "TEXTAREA"
				? HTMLTextAreaElement.prototype
				: HTMLInputElement.prototype;
		const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
		if (setter) setter.call(el, "không");
		else el.value = "không";
		el.dispatchEvent(
			new InputEvent("input", {
				bubbles: true,
				inputType: "insertText",
				data: "không",
			}),
		);
		el.dispatchEvent(new Event("change", { bubbles: true }));
	};
	function fillText() {
		const textarea = all("textarea");
		const textInputs = all(
			'input[type="text"], input:not([type]), [contenteditable="true"], [role="textbox"]',
		).filter((el) => !textarea.includes(el));
		result.textareas = textarea.length;
		result.textInputs = textInputs.length;
		// Only autofill free-text controls. Skip search/identity fields whenever they are detected.
		const fields = [...textarea, ...textInputs].filter((el) => {
			if (!usable(el)) return false;
			const context = [
				el.getAttribute("placeholder"),
				el.getAttribute("aria-label"),
				el.name,
				el.id,
			]
				.join(" ")
				.toLowerCase();
			return !/(họ tên|họ và tên|mã sinh viên|mssv|email|điện thoại|tìm kiếm|search|username|password|lớp học)/i.test(
				context,
			);
		});
		for (const el of fields) {
			if (el.isContentEditable) {
				if (fill) {
					el.focus();
					el.textContent = "không";
					el.dispatchEvent(
						new InputEvent("input", {
							bubbles: true,
							inputType: "insertText",
							data: "không",
						}),
					);
				}
				if (el.textContent.trim() === "không") result.filledText++;
			} else {
				if (fill) setText(el);
				if (el.value === "không") result.filledText++;
			}
		}
		if (!textarea.length)
			result.notes.push(
				"Không có <textarea>. Kiểm tra input text / textbox (nếu có).",
			);
	}
	const radios = all('input[type="radio"]');
	result.radios = radios.length;
	const available = radios.filter(usable);
	const availableSet = new Set(available);

	// Unlike ordinary HTML forms, this HCMUE MUI app uses the same radio name
	// across many separate questions. Grouping by name merges the entire form.
	const containerSelector =
		'[role="radiogroup"], .MuiRadioGroup-root, .MuiFormGroup-root, fieldset';
	const groups = [];
	const assigned = new Set();
	const optionsInside = (node) =>
		available.filter((x) => node.contains(x) && !assigned.has(x));
	const add = (options, reason) => {
		const distinct = [...new Set(options)].filter(
			(x) => availableSet.has(x) && !assigned.has(x),
		);
		if (distinct.length < 2) return false;
		distinct.forEach((x) => assigned.add(x));
		groups.push({ options: distinct, reason });
		return true;
	};

	// Prefer innermost radio groups, so a page-wide parent does not absorb children.
	const groupContainers = all(containerSelector).sort((a, b) => {
		const depth = (el) => {
			let n = 0;
			while (el.parentElement) {
				n++;
				el = el.parentElement;
			}
			return n;
		};
		return depth(b) - depth(a);
	});
	for (const node of groupContainers) add(optionsInside(node), "mui/aria");

	// Fallback: find the smallest ancestor containing 2+ options. Reject very large
	// ancestors because they can represent whole sections, not individual questions.
	for (const radio of available) {
		if (assigned.has(radio)) continue;
		let node = radio.parentElement;
		while (
			node &&
			node !== document.body &&
			node !== document.documentElement
		) {
			const opts = optionsInside(node);
			if (opts.length >= 2 && opts.length <= 12) {
				add(opts, "nearest ancestor");
				break;
			}
			node = node.parentElement;
		}
	}
	result.groups = groups.length;
	result.ungrouped = available.filter((r) => !assigned.has(r)).length;
	result.examples.push(
		"Các kích thước nhóm đầu: " +
			groups
				.slice(0, 15)
				.map((g) => `${g.options.length}(${g.reason})`)
				.join(", "),
	);
	result.examples.push(
		"Tần suất name: " +
			Array.from(new Set(available.map((r) => r.name)))
				.slice(0, 4)
				.join(", "),
	);

	// All groups having the same HTML name causes the browser to uncheck earlier
	// choices. Temporarily namespace each question's controls so clicking multiple
	// questions works, while dispatching genuine clicks for React/MUI handlers.
	if (fill) {
		const names = new Map();
		for (const g of groups) {
			for (const opt of g.options) {
				if (!opt.name) continue;
				names.set(opt.name, (names.get(opt.name) || 0) + 1);
			}
		}
		if ([...names.values()].some((n) => n > 12)) {
			groups.forEach((g, i) => {
				for (const radio of g.options) {
					if (!radio.dataset.hcmueAutofillOriginalName)
						radio.dataset.hcmueAutofillOriginalName = radio.name;
					radio.name = `hcmue-survey-question-${i}`;
				}
			});
			result.notes.push(
				"Đã tách tên radio trùng nhau theo từng câu hỏi trong DOM để tránh mất lựa chọn trước.",
			);
		}
		for (let i = 0; i < groups.length; i++) {
			const group = groups[i];
			const target = group.options[group.options.length - 1];
			try {
				// Real click lets React update its own controlled form state.
				target.click();
				result.clicked++;
			} catch (e) {
				result.notes.push(
					"Không click được nhóm " + (i + 1) + ": " + e.message,
				);
			}
			if (i % 15 === 14) await new Promise((resolve) => setTimeout(resolve, 0));
		}
		// Give React a chance to render conditional text fields.
		await new Promise((resolve) => setTimeout(resolve, 150));
	}
	fillText();
	result.checkedGroups = groups.filter((g) =>
		g.options.some((r) => r.isConnected && r.checked),
	).length;
	if (fill && result.checkedGroups < result.groups) {
		result.notes.push(
			"CẢNH BÁO: Một số nhóm không còn checked. Có thể form thay đổi DOM hoặc React cập nhật lại tên radio. Hãy kiểm tra bằng mắt.",
		);
	}
	if (result.ungrouped)
		result.notes.push(
			"Có radio chưa nhóm được; không tự chọn để tránh nhầm câu hỏi.",
		);
	if (!result.groups) result.notes.push("Không nhận diện được nhóm radio.");
	return result;
}
