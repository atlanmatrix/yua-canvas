import { expect, test } from "@playwright/test";

test("3-way canvas diff/merge handles disjoint edits, tombstones, locked cards, nested boards, and resolutions", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const { diffAndMergeBoards, applyConflictResolutions } = await import(
      "/src/canvasMerge.ts"
    );
    const { stampBoardChanges } = await import("/src/canvasSyncMeta.ts");

    const base = {
      version: 1 as const,
      id: "root",
      view: { x: 0, y: 0, z: 1 },
      sync: { schema: 2 as const, updatedAt: 1000, clientId: "base" },
      cards: [
        {
          id: "c1",
          kind: "text" as const,
          title: "共享卡片",
          x: 20,
          y: 20,
          width: 200,
          height: 100,
          text: "initial",
          color: "default",
          updatedAt: 1000,
        },
        {
          id: "c-del",
          kind: "text" as const,
          title: "待删卡片",
          x: 260,
          y: 20,
          width: 200,
          height: 100,
          text: "to remove",
          updatedAt: 1000,
        },
        {
          id: "c-mod-del",
          kind: "text" as const,
          title: "修改删除冲突",
          x: 500,
          y: 20,
          width: 200,
          height: 100,
          text: "before",
          updatedAt: 1000,
        },
        {
          id: "sub1",
          kind: "canvas" as const,
          title: "嵌套画布",
          x: 40,
          y: 200,
          width: 240,
          height: 150,
          updatedAt: 1000,
          canvas: {
            version: 1 as const,
            id: "sub-1",
            view: { x: 0, y: 0, z: 1 },
            cards: [
              {
                id: "child-1",
                kind: "text" as const,
                title: "子卡片",
                x: 10,
                y: 10,
                width: 180,
                height: 90,
                text: "child base",
                updatedAt: 1000,
              },
            ],
            groups: [],
          },
        },
      ],
      groups: [],
      connections: [],
      strokes: [],
    };

    const localEdited = structuredClone(base);
    localEdited.cards[0].text = "local text";
    localEdited.cards = localEdited.cards.filter((c) => c.id !== "c-del");
    localEdited.cards.push({
      id: "c-local-new",
      kind: "text" as const,
      title: "本地新增",
      x: 40,
      y: 420,
      width: 180,
      height: 90,
      text: "added locally",
    } as any);
    localEdited.cards.find((c) => c.id === "sub1")!.canvas!.cards[0].text =
      "local child";
    const stampedLocal = stampBoardChanges(base as any, localEdited as any, 2000);

    const remoteEdited = structuredClone(base);
    // Remote edits color only on c1 (disjoint from local text edit!)
    remoteEdited.cards[0].color = "teal";
    remoteEdited.cards[0].updatedAt = 2100;
    // Remote removes c-mod-del while local left it untouched, OR wait: local touches c-mod-del and remote deletes it
    remoteEdited.cards = remoteEdited.cards.filter((c) => c.id !== "c-mod-del");
    remoteEdited.sync = {
      schema: 2 as const,
      updatedAt: 2200,
      tombstones: { "card:c-mod-del": 2200 },
    };
    remoteEdited.cards.push({
      id: "c-remote-new",
      kind: "text" as const,
      title: "云端新增",
      x: 340,
      y: 420,
      width: 180,
      height: 90,
      text: "added remotely",
      updatedAt: 2200,
    } as any);
    remoteEdited.cards.find((c) => c.id === "sub1")!.canvas!.cards[0].text =
      "remote child";

    // Also modify c-mod-del locally so it conflicts with remote deletion
    const localWithModDel = structuredClone(stampedLocal);
    const modCard = localWithModDel.cards.find((c) => c.id === "c-mod-del")!;
    modCard.text = "edited locally before sync";
    modCard.updatedAt = 2150;

    const merged = await diffAndMergeBoards(
      base as any,
      remoteEdited as any,
      localWithModDel as any,
    );

    const c1Merged = merged.merged.cards.find((c) => c.id === "c1")!;
    const resolved = applyConflictResolutions({
      baseMerged: merged.merged,
      localBoard: localWithModDel as any,
      remoteBoard: remoteEdited as any,
      conflicts: merged.conflicts,
      choices: Object.fromEntries(
        merged.conflicts.map((c) => [
          c.id,
          c.entityId === "c-mod-del" ? "local" : "both",
        ]),
      ),
    });

    const subCards =
      resolved.cards.find((c) => c.id === "sub1")?.canvas?.cards || [];

    return {
      stampedDelTombstone: stampedLocal.sync?.tombstones?.["card:c-del"] === 2000,
      stampedLocalNewAt:
        stampedLocal.cards.find((c) => c.id === "c-local-new")?.updatedAt ===
        2000,
      c1Text: c1Merged.text,
      c1Color: c1Merged.color,
      hasLocalNew: merged.merged.cards.some((c) => c.id === "c-local-new"),
      hasRemoteNew: merged.merged.cards.some((c) => c.id === "c-remote-new"),
      cDelRemoved: !merged.merged.cards.some((c) => c.id === "c-del"),
      autoMergedCount: merged.autoMergedCount,
      conflictIds: merged.conflicts.map((c) => c.entityId).sort(),
      conflictTypes: Object.fromEntries(
        merged.conflicts.map((c) => [c.entityId, c.conflictType]),
      ),
      resolvedHasModDel: resolved.cards.some((c) => c.id === "c-mod-del"),
      subCardTexts: subCards.map((c) => c.text).sort(),
    };
  });

  expect(result.stampedDelTombstone).toBe(true);
  expect(result.stampedLocalNewAt).toBe(true);
  expect(result.c1Text).toBe("local text");
  expect(result.c1Color).toBe("teal");
  expect(result.hasLocalNew).toBe(true);
  expect(result.hasRemoteNew).toBe(true);
  expect(result.cDelRemoved).toBe(true);
  expect(result.autoMergedCount).toBeGreaterThanOrEqual(3);
  expect(result.conflictIds).toEqual(["c-mod-del", "child-1"]);
  expect(result.conflictTypes["c-mod-del"]).toBe("modify_delete");
  expect(result.conflictTypes["child-1"]).toBe("modify_modify");
  expect(result.resolvedHasModDel).toBe(true);
  expect(result.subCardTexts).toEqual(["local child", "remote child"]);
});

test("conflict elimination merges disjoint lines, split scalars, sub-item fields, no-base schedules, and partial conflict fields", async ({
  page,
}) => {
  await page.goto("/");
  const outcome = await page.evaluate(async () => {
    const { diffAndMergeBoards, applyConflictResolutions } = await import(
      "/src/canvasMerge.ts"
    );
    const { diff3Lines } = await import("/src/canvasMergeHelpers.ts");

    const diffOk = diff3Lines(
      "line1\nline2\nline3\nline4\n",
      "line1 remote\nline2\nline3\nline4\n",
      "line1\nline2\nline3\nline4 local\n",
    );
    const diffOverlap = diff3Lines(
      "line1\nline2\n",
      "line1 A\nline2\n",
      "line1 B\nline2\n",
    );

    const base = {
      version: 1 as const,
      id: "root",
      view: { x: 0, y: 0, z: 1 },
      cards: [
        {
          id: "doc1",
          kind: "file" as const,
          title: "notes.md",
          x: 20,
          y: 20,
          width: 260,
          height: 160,
          text: "alpha\nbeta\ngamma\ndelta\n",
          markdownMode: "source" as const,
          color: "#ffffff",
          updatedAt: 1000,
        },
        {
          id: "todo1",
          kind: "todo" as const,
          title: "Checklist",
          x: 320,
          y: 20,
          width: 240,
          height: 160,
          text: "",
          color: "#ffffff",
          tasks: [{ id: "t1", text: "Ship sync", done: false }],
          updatedAt: 1000,
        },
        {
          id: "c-partial",
          kind: "text" as const,
          title: "Partial",
          x: 620,
          y: 20,
          width: 220,
          height: 120,
          text: "original",
          color: "#ffffff",
          updatedAt: 1000,
        },
      ],
      groups: [],
    };

    const remote = structuredClone(base);
    remote.cards[0].text = "alpha REMOTE\nbeta\ngamma\ndelta\n";
    remote.cards[0].markdownMode = "wysiwyg";
    remote.cards[1].tasks![0].text = "Ship v2 sync";
    remote.cards[2].color = "#ccffcc";
    remote.cards[2].text = "remote overwrite";
    (remote as any).schedule = {
      version: 1,
      month: "2026-12",
      selectedDate: "2026-12-14",
      items: [
        {
          id: "s-remote",
          date: "2026-12-14",
          time: "09:00-10:00",
          title: "Remote item",
        },
      ],
    };

    const local = structuredClone(base);
    local.cards[0].text = "alpha\nbeta\ngamma\ndelta LOCAL\n";
    local.cards[1].tasks![0].done = true;
    local.cards[2].text = "local overwrite";
    (local as any).schedule = {
      version: 1,
      month: "2026-12",
      selectedDate: "2026-12-14",
      items: [
        {
          id: "s-local",
          date: "2026-12-15",
          time: "14:00-15:00",
          title: "Local item",
        },
      ],
    };

    const merged = await diffAndMergeBoards(base as any, remote as any, local as any);
    const resolved = applyConflictResolutions({
      baseMerged: merged.merged,
      localBoard: local as any,
      remoteBoard: remote as any,
      conflicts: merged.conflicts,
      choices: Object.fromEntries(merged.conflicts.map((c) => [c.id, "local" as const])),
    });

    const doc = merged.merged.cards.find((c) => c.id === "doc1")!;
    const todo = merged.merged.cards.find((c) => c.id === "todo1")!;
    const partial = resolved.cards.find((c) => c.id === "c-partial")!;
    const schedIds = (merged.merged.schedule?.items || []).map((i) => i.id).sort();

    return {
      diffOk,
      diffOverlapConflicted: diffOverlap.conflicted,
      conflictIds: merged.conflicts.map((c) => c.entityId),
      conflictFields: merged.conflicts[0]?.fields,
      docText: doc.text,
      docMode: doc.markdownMode,
      todoTask: todo.tasks?.[0],
      schedIds,
      partialText: partial.text,
      partialColor: partial.color,
    };
  });

  expect(outcome.diffOk).toEqual({
    text: "line1 remote\nline2\nline3\nline4 local\n",
    conflicted: false,
  });
  expect(outcome.diffOverlapConflicted).toBe(true);
  expect(outcome.conflictIds).toEqual(["c-partial"]);
  expect(outcome.conflictFields).toEqual(["text"]);
  expect(outcome.docText).toBe("alpha REMOTE\nbeta\ngamma\ndelta LOCAL\n");
  expect(outcome.docMode).toBe("wysiwyg");
  expect(outcome.todoTask).toEqual({
    id: "t1",
    text: "Ship v2 sync",
    done: true,
  });
  expect(outcome.schedIds).toEqual(["s-local", "s-remote"]);
  expect(outcome.partialText).toBe("local overwrite");
  expect(outcome.partialColor).toBe("#ccffcc");
});

test("3-way merge handles view and activePath metadata without conflicts", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const { diffAndMergeBoards } = await import("/src/canvasMerge.ts");
    const base = {
      version: 1 as const,
      id: "root",
      view: { x: 65, y: 55, z: 1 },
      sync: { schema: 2 as const, updatedAt: 1000 },
      groups: [],
      cards: [
        {
          id: "sub",
          kind: "canvas" as const,
          title: "Sub",
          text: "",
          x: 100,
          y: 100,
          color: "#ffffff",
          canvas: {
            version: 1 as const,
            id: "sub-id",
            view: { x: 10, y: 20, z: 1 },
            groups: [],
            cards: [],
          },
        },
      ],
    };

    // Only local changed view & activePath
    const localOnly = structuredClone(base);
    localOnly.view = { x: 200, y: -50, z: 1.4 };
    (localOnly as any).activePath = ["sub"];
    localOnly.sync = { schema: 2, updatedAt: 2000 };
    const rLocal = await diffAndMergeBoards(base, base, localOnly);

    // Only remote changed view & activePath
    const remoteOnly = structuredClone(base);
    remoteOnly.view = { x: -300, y: 80, z: 0.7 };
    (remoteOnly as any).activePath = ["sub"];
    remoteOnly.sync = { schema: 2, updatedAt: 2000 };
    const rRemote = await diffAndMergeBoards(base, remoteOnly, base);

    // Both changed view & activePath -> newer sync.updatedAt wins with zero conflicts
    const localNewer = structuredClone(base);
    localNewer.view = { x: 500, y: 500, z: 2 };
    (localNewer as any).activePath = ["sub"];
    localNewer.sync = { schema: 2, updatedAt: 5000 };

    const remoteOlder = structuredClone(base);
    remoteOlder.view = { x: -100, y: -100, z: 0.5 };
    (remoteOlder as any).activePath = ["missing-id"];
    remoteOlder.sync = { schema: 2, updatedAt: 3000 };
    const rLocalWins = await diffAndMergeBoards(base, remoteOlder, localNewer);

    const remoteNewer = structuredClone(remoteOlder);
    remoteNewer.sync = { schema: 2, updatedAt: 8000 };
    const rRemoteWins = await diffAndMergeBoards(base, remoteNewer, localNewer);

    return {
      localOnly: {
        conflicts: rLocal.conflicts.length,
        view: rLocal.merged.view,
        activePath: rLocal.merged.activePath,
      },
      remoteOnly: {
        conflicts: rRemote.conflicts.length,
        view: rRemote.merged.view,
        activePath: rRemote.merged.activePath,
      },
      localWins: {
        conflicts: rLocalWins.conflicts.length,
        view: rLocalWins.merged.view,
        activePath: rLocalWins.merged.activePath,
      },
      remoteWins: {
        conflicts: rRemoteWins.conflicts.length,
        view: rRemoteWins.merged.view,
        activePath: rRemoteWins.merged.activePath,
      },
    };
  });

  expect(result.localOnly).toEqual({
    conflicts: 0,
    view: { x: 200, y: -50, z: 1.4 },
    activePath: ["sub"],
  });
  expect(result.remoteOnly).toEqual({
    conflicts: 0,
    view: { x: -300, y: 80, z: 0.7 },
    activePath: ["sub"],
  });
  expect(result.localWins).toEqual({
    conflicts: 0,
    view: { x: 500, y: 500, z: 2 },
    activePath: ["sub"],
  });
  expect(result.remoteWins).toEqual({
    conflicts: 0,
    view: { x: -100, y: -100, z: 0.5 },
    activePath: undefined,
  });
});

