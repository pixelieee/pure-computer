import assert from "node:assert/strict";
import { test } from "node:test";
import { risk } from "../dist/safety/risk.js";
import { node } from "./fixtures/fake.mjs";

const press = (name, over = {}, title = "Window", nodes = []) => risk("press", undefined, node("button", name, over), title, nodes);

test("names that may not be undone, in English and Chinese", () => {
  const risky = [
    "Delete",
    "&Delete",
    "Send now",
    "SEND",
    "Pay ¥20",
    "Place order",
    "Publish",
    "Don’t save",
    "Sign out",
    "De\u200blete",
    "Ｄｅｌｅｔｅ",
    "Empty Recycle Bin",
  ];
  const chinese = ["删除", "永久刪除", "发送", "立即支付", "发布文章", "不保存", "提交订单", "转账", "清空回收站", "退出登录"];
  for (const name of [...risky, ...chinese]) assert.ok(press(name), name);
});

test("ordinary names pass", () => {
  for (const name of ["Next", "Open", "Payload", "Sender name", "Undeleted items", "Bold", "Format", "下一步", "打开", "设置"])
    assert.equal(press(name), undefined, name);
});

test("a button without a name is asked about, and its id counts", () => {
  assert.match(press(""), /no name/);
  assert.match(press("", { id: "btnDeleteAll" }), /"Delete"/);
});

test("OK means what its dialog asks", () => {
  const question = [node("text", "Delete the file?")];
  assert.ok(press("OK", {}, "Notes", question));
  assert.ok(press("确定", {}, "删除文件", []));
  assert.equal(press("OK", {}, "Notes", [node("text", "Saved.")]), undefined);
});

test("Enter and Delete are asked about, other keys and actions are not", () => {
  const field = node("field", "Message");
  assert.ok(risk("key", "Enter", field, "Chat", []));
  assert.ok(risk("key", "Delete", field, "Chat", []));
  assert.equal(risk("key", "Down", field, "Chat", []), undefined);
  assert.equal(risk("set", "delete everything", field, "Chat", []), undefined);
});
