// Writes public/threadcount.shortcut: the Shortcut that reads Messages on an
// iPhone and sends them to threadcount-relay (which decides what it reads).
//
//   node scripts/build-threadcount-shortcut.mjs [--site https://…] [--out file]
//
// Needs a Mac: Apple's `shortcuts sign` signs it, or iOS won't add it. Its
// name on the phone is the file's name, and the page starts it by that name.
// --site is for trying a deploy preview; the site is fixed in the Shortcut
// on purpose, so no other page can have it send messages somewhere else.

import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** Between two messages' JSON, and in no message. */
export const BETWEEN = "\n␞␞␞\n";
const MOST_STRETCHES = 400; // a run's memory only grows; the page can start another

const OBJ = "\ufffc"; // stands for a variable inside text
let made = 0;
const uuid = () => `7C0A0000-0000-4000-8000-${String(++made).padStart(12, "0")}`; // the same each build
const action = (id, params = {}) => ({ WFWorkflowActionIdentifier: id.includes(".apple.") ? id : `is.workflow.actions.${id}`, WFWorkflowActionParameters: { UUID: uuid(), ...params } });
const prop = (name) => ({ Type: "WFPropertyVariableAggrandizement", PropertyName: name });
const variable = (name, ...props) => ({ Type: "Variable", VariableName: name, ...(props.length ? { Aggrandizements: props.map(prop) } : {}) });
const outputOf = (a, name) => ({ Type: "ActionOutput", OutputUUID: a.WFWorkflowActionParameters.UUID, OutputName: name });
const attach = (ref) => ({ Value: ref, WFSerializationType: "WFTextTokenAttachment" });
/** text`…${ref}…` with variables in it. */
function text(strings, ...refs) {
	let string = strings[0];
	const attachmentsByRange = {};
	refs.forEach((ref, i) => {
		attachmentsByRange[`{${string.length}, 1}`] = ref;
		string += OBJ + strings[i + 1];
	});
	return { Value: { string, attachmentsByRange }, WFSerializationType: "WFTextTokenString" };
}
const fields = (o) => ({ Value: { WFDictionaryFieldValueItems: Object.entries(o).map(([k, v]) => ({ WFItemType: 0, WFKey: text([k]), WFValue: v })) }, WFSerializationType: "WFDictionaryFieldValue" });
const keep = (a, out, name) => [a, action("setvariable", { WFInput: attach(outputOf(a, out)), WFVariableName: name })];
const block = (id, start, body) => {
	const GroupingIdentifier = uuid();
	return [action(id, { GroupingIdentifier, WFControlFlowMode: 0, ...start }), ...body, action(id, { GroupingIdentifier, WFControlFlowMode: 2 })];
};
const LESS = 0, GREATER = 2, IS = 4;
const when = (name, WFCondition, value, body) =>
	block("conditional", { WFInput: { Type: "Variable", Variable: attach(variable(name)) }, WFCondition, ...(WFCondition === IS ? { WFConditionalActionString: text([value]) } : { WFNumberValue: String(value) }) }, body);
const tell = (title, message, cancel = false) => action("alert", { WFAlertActionTitle: title, WFAlertActionMessage: message, WFAlertActionCancelButtonShown: cancel });

export function workflow(site) {
	made = 0;
	const post = (act, body) => action("downloadurl", {
		WFURL: `${site}/.netlify/functions/threadcount-relay?do=${act}`,
		WFHTTPMethod: "POST",
		ShowHeaders: true,
		WFHTTPHeaders: fields({ "x-threadcount-relay": text`${variable("Token")}` }),
		WFHTTPBodyType: "JSON",
		WFJSONValues: fields(body),
	});
	// Through a Text action: an If given a value straight from a dictionary stops
	// the run with "Please choose a value for each parameter in this action".
	const reply = (key, name) => {
		const got = action("getvalueforkey", { WFInput: attach(variable("Reply")), WFGetDictionaryValueType: "Value", WFDictionaryKey: key });
		return [got, ...keep(action("gettext", { WFTextActionText: text`${outputOf(got, "Dictionary Value")}` }), "Text", name)];
	};
	const asDate = (from, name) => keep(action("detect.date", { WFInput: attach(variable(from)) }), "Dates", name);
	const within = (Operator, name) => ({ Operator, Property: "date", Removable: true, Values: { Date: attach(variable(name)) } });
	const find = action("com.apple.MobileSMS.MessageEntity", {
		AppIntentDescriptor: { ActionRequiresAppInstallation: true, AppIntentIdentifier: "MessageEntity", BundleIdentifier: "com.apple.MobileSMS", Name: "Messages", TeamIdentifier: "0000000000" },
		WFContentItemFilter: {
			Value: { WFActionParameterFilterPrefix: 1, WFContentPredicateBoundedDate: false, WFActionParameterFilterTemplates: [within(GREATER, "From"), within(LESS, "To")] },
			WFSerializationType: "WFContentPredicateTableTemplate",
		},
		WFContentItemLimitEnabled: true,
		WFContentItemLimitNumber: 500,
	});

	const M = (...props) => text`${variable("Repeat Item 2", ...props)}`;
	const sent = action("format.date", { WFDate: M("date"), WFDateFormatStyle: "ISO 8601", WFISO8601IncludeTime: true });
	const each = block("repeat.each", { WFInput: attach(variable("Found")) }, [
		sent,
		action("dictionary", {
			WFItems: fields({
				date: text`${outputOf(sent, "Formatted Date")}`,
				body: M("body"),
				from: M("author"),
				chat: M("conversation", "displayName"),
				chatId: M("conversation", "conversationGUID"),
				id: M("GUID"),
				type: M("messageType"),
				reaction: M("reaction"),
				to: M("referencedMessage", "GUID"),
				service: M("service"),
			}),
		}),
	]);
	const start = post("next", { version: text`2` });
	const batch = post("batch", { from: text`${variable("FromText")}`, to: text`${variable("ToText")}`, count: text`${variable("Count")}`, records: text`${variable("Records")}` });

	const actions = [
		...keep(action("gettext", { WFTextActionText: text`${{ Type: "ExtensionInput" }}` }), "Text", "Token"),
		tell("Send messages to threadcount?", `Only continue if you just tapped Start on ${new URL(site).host}. Your messages go through that site to the page you have open, then are deleted from it.`, true),
		...keep(start, "Contents of URL", "Reply"),
		...block("repeat.count", { WFRepeatCount: MOST_STRETCHES }, [
			...reply("more", "More"),
			...when("More", IS, "no", [tell("All done", "Go back to threadcount."), action("exit")]),
			...reply("from", "FromText"),
			...reply("to", "ToText"),
			...asDate("FromText", "From"),
			...asDate("ToText", "To"),
			...keep(find, "Message", "Found"),
			...keep(action("count", { Input: attach(variable("Found")), WFCountType: "Items" }), "Count", "Count"),
			...keep(action("gettext", { WFTextActionText: text`` }), "Text", "Records"),
			...when("Count", GREATER, 0, when("Count", LESS, 450, [
				...each,
				...keep(action("text.combine", { text: attach(outputOf(each.at(-1), "Repeat Results")), WFTextSeparator: "Custom", WFTextCustomSeparator: BETWEEN }), "Combined Text", "Records"),
			])),
			...keep(batch, "Contents of URL", "Reply"),
		]),
		tell("Taking a break", "There's more to read. Go back to threadcount and tap Continue."),
	];
	return {
		WFWorkflowActions: actions,
		WFWorkflowClientVersion: "5037.0.19",
		WFWorkflowMinimumClientVersion: 1113,
		WFWorkflowMinimumClientVersionString: "1113",
		WFWorkflowIcon: { WFWorkflowIconGlyphNumber: 59511, WFWorkflowIconStartColor: 4292093695 },
		WFWorkflowImportQuestions: [],
		WFWorkflowInputContentItemClasses: ["WFStringContentItem"],
		WFWorkflowOutputContentItemClasses: [],
		WFWorkflowTypes: [],
		WFWorkflowHasShortcutInputVariables: true,
		WFWorkflowHasOutputFallback: false,
		WFWorkflowNoInputBehavior: { Name: "WFWorkflowNoInputBehaviorShowError", Parameters: { Error: "Start this from threadcount, on maxeisen.me." } },
	};
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
	const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
	const site = arg("--site", "https://maxeisen.me");
	const out = path.resolve(arg("--out", "public/threadcount.shortcut"));
	const dir = mkdtempSync(path.join(os.tmpdir(), "shortcut-"));
	try {
		const raw = path.join(dir, "threadcount.shortcut");
		writeFileSync(raw, JSON.stringify(workflow(site)));
		execFileSync("plutil", ["-convert", "binary1", raw]);
		execFileSync("shortcuts", ["sign", "--mode", "anyone", "--input", raw, "--output", out], { stdio: "inherit" });
		console.log(`Wrote ${out} for ${site}`);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
