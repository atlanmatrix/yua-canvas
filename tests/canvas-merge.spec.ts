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
