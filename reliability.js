(() => {
  const $ = (id) => document.getElementById(id);
  const pct = (value) => value == null || Number.isNaN(Number(value)) ? "—" : (100 * Number(value)).toFixed(2) + "%";
  const interval = (pair) => !pair ? "—" : pct(pair[0]) + "–" + pct(pair[1]);
  const yuan = (value) => value == null || Number.isNaN(Number(value)) ? "N/A" : Number(value).toFixed(2) + "元";
  const spText = (value) => value == null || Number.isNaN(Number(value)) ? "缺价" : Number(value).toFixed(2);
  const statusText = {
    unknown: "未知/证据不足",
    observation: "观察",
    not_met: "未达标",
    unproven: "未证",
    pending: "待结算",
    baseline_observation: "市场基线观察",
    historical_90_candidate_needs_future_open: "历史候选，仍待未来开封",
  };
  let cache = null;

  function card(title, body) {
    return `<article class="reliability-card"><b>${title}</b>${body}</article>`;
  }

  function fold(title, body) {
    return `<details class="reliability-fold"><summary>${title}</summary><div class="reliability-fold-body">${body}</div></details>`;
  }

  function statsLine(stats) {
    if (!stats) return "<p>无样本</p>";
    return `<p>样本 ${stats.n ?? "—"} · 命中 ${stats.hits ?? "—"} · 命中率 ${pct(stats.rate)} · 区间 ${interval(stats.wilson95)} · 覆盖 ${pct(stats.coverage)}</p>`;
  }

  function quoteLine(quotes) {
    return (quotes || []).map((item) => `${item.label || item.pick} SP ${spText(item.sp)}`).join(" · ") || "无报价";
  }

  function renderCurrentTeams(current) {
    const cards = current?.cards || [];
    if (!cards.length) return `<div class="reliability-empty">当日真实比赛快照未挂接</div>`;
    return cards.map((row) => {
      const had = row.had || {};
      const hhad = row.hhad || {};
      const handicap = hhad.line == null ? null : Number(hhad.line);
      const signed = handicap != null && Number.isFinite(handicap) ? ((handicap > 0 ? "+" : "") + handicap) : null;
      const handicapPicks = (hhad.pick_labels || []).map(label => signed && label.endsWith("(" + signed + ")") ? label.slice(0, -(signed.length + 2)) : label).join(" ") || "让球选项未知";
      const hadBody = had.status === "unknown"
        ? `<p>胜平负：未知 · ${had.reason || "缺玩法或概率"}</p>`
        : `<p class="reliability-pick-row"><span><span class="reliability-pick-label">方向</span>${(had.pick_labels || []).map(label => ({ "主胜": "胜", "客胜": "负", "平": "平" }[label] || label)).join(" ") || "选项未知"}</span><strong>${pct(had.p)}</strong></p>`;
      const hhadBody = hhad.status === "unknown"
        ? `<p>让球：未知 · ${hhad.reason || "缺玩法、让球线或概率"}</p>`
        : `<p class="reliability-pick-row"><span><span class="reliability-pick-label">让球${signed == null ? "（未知）" : "（" + signed + "）"}</span>${handicapPicks}</span><strong>${pct(hhad.p)}</strong></p>`;
      const identityNote = row.api_fixture_id ? "身份已核" : "API身份未知";
      return `<details class="reliability-event reliability-current-card reliability-row-fold">
        <summary title="展开数据详情"><div class="reliability-row-main"><div class="reliability-match-header"><b title="方向以主队为准">${row.match_no || ""} ${row.home || ""} vs ${row.away || ""}</b>
        <span class="reliability-status">${row.status === "unknown" ? "观察/未达验收" : (row.reliability_status || "观察/未达验收")}</span></div>
        ${hadBody}${hhadBody}</div><i class="reliability-row-chevron" aria-hidden="true">›</i></summary>
        <div class="reliability-fold-body"><h4>数据详情</h4><p>${row.league || ""} · 开球 ${row.kickoff || "未知"} · ${identityNote}</p><p>胜平负：${quoteLine(row.had_quotes)}</p><p>让球：${quoteLine(row.hhad_quotes)}</p><p>报价时点 ${row.quote_at || "未知"} · 官方ID ${row.official_match_id || "未知"} · API ${row.api_fixture_id || "未知"}</p><p>参考报价；样本及校准见历史研究。</p></div>
      </details>`;
    }).join("");
  }

  function renderTeam(data) {
    const team = data.reliable_team || {};
    const current = data.current_day || {};
    const all = team.market_non_draw_all || {};
    const ge80 = team.market_non_draw_ge80 || {};
    const v5 = team.v5_2026_diagnostic || {};
    const cards = [
      card("当日真实场次", `<p>${current.match_count ?? 0} 场已挂接 · 摘要 ${current.source?.snapshot_digest || "未挂接"}</p><p>观察时点 ${current.source?.beijing_now || "—"} · 已验证可靠队：无，全部观察/未达验收</p>`),
      card("市场排平全量", statsLine(all) + `<p class="reliability-status">${statusText[all.status] || all.status || "观察"}</p>`),
      card("市场排平≥80%", statsLine(ge80) + `<p>${ge80.note || ""}</p><p class="reliability-status">${statusText[ge80.status] || "观察"}</p>`),
    ];
    const eventBlocks = Object.entries(v5).map(([eventId, block]) => {
      const label = ({
        had_single: "胜平负单向", had_double: "胜平负双向", non_draw: "排平",
        hhad_single: "让球单向", hhad_double: "让球双向", ttg_2: "进球两档",
        ttg_3: "进球三档", crs_top3: "比分前三", crs_exact: "精确比分",
      })[eventId] || eventId;
      const unknown = block.unknown_matches ? `<p>缺概率场次 ${block.unknown_matches}，状态未知</p>` : "";
      return `<section class="reliability-event"><b>${label}</b><span class="reliability-status">${statusText[block.status] || block.status}</span>${statsLine(block.all)}${unknown}<p>最高单场概率 ${pct(block.p_max)} · 2026仅诊断</p></section>`;
    }).join("");
    const prospective = (team.prospective || []).map((row) => {
      const width = row.width_choice ? ` · 冻结宽度 ${row.width_choice.width} · ${row.width_choice.event_id}` : "";
      return `<div class="reliability-event"><b>${row.home || ""} VS ${row.away || ""}</b><span class="reliability-status">待结算</span><p>排平概率 ${pct(row.p)}${width} · 前瞻无标签冻结</p></div>`;
    }).join("") || `<div class="reliability-empty">当前无前瞻场次</div>`;
    $("reliabilityTeamPanel").innerHTML =
      `<h3>当日可靠队 · 真实球队与具体玩法</h3>` +
      `<p class="reliability-note">${current.match_count ?? 0} 场 · 已验证可靠队：无 · 观察时点 ${current.source?.beijing_now || "—"}</p>` +
      `<div class="reliability-current-list">${renderCurrentTeams(current)}</div>` +
      fold("历史校准与样本统计", `<div class="reliability-grid">${cards.join("")}</div>${eventBlocks || '<div class="reliability-empty">暂无分玩法样本</div>'}`) +
      fold("前瞻观察", prospective);
  }

  function legalParlay(widths) {
    if (!Array.isArray(widths) || widths.length < 2 || widths.length > 5) return false;
    if (widths.some((width) => width !== 1 && width !== 2)) return false;
    if (widths.every((width) => width === 2)) return false;
    const combos = widths.reduce((prod, width) => prod * width, 1);
    return combos <= (2 ** (widths.length - 1));
  }

  function renderComboRows(rows) {
    return (rows || []).filter((row) => legalParlay(row.widths)).map((row) => {
      const title = (row.legs || []).map((leg) => {
        const picks = (leg.pick_labels || []).map(label => leg.play === "had" ? ({ "主胜": "胜", "客胜": "负", "平": "平" }[label] || label) : label).join("/") || "选项未知";
        return `<span>${leg.home || "主队未知"} vs ${leg.away || "客队未知"} · ${picks}</span>`;
      }).join("<br>");
      const legs = (row.legs || []).map((leg) => {
        const quotes = (leg.quotes || []).map((item) => `${item.label || item.pick}@${spText(item.sp)}`).join("/");
        const signed = leg.line == null ? "" : ((Number(leg.line) > 0 ? "+" : "") + leg.line);
        const line = leg.play === "hhad" ? ` 让球线 ${signed || "未知"}` : "";
        const api = leg.api_fixture_id ? `API ${leg.api_fixture_id}` : "API身份未知";
        return `<div>${leg.match_no || ""} ${leg.home}（主） vs ${leg.away}（客） · ${leg.play === "had" ? "胜平负" : leg.play === "hhad" ? "让球" : (leg.play_label || leg.play)}${line} · 选择 ${(leg.pick_labels || []).join("/")} · 概率 ${pct(leg.p)} · 参考SP ${quotes} · ${api}</div>`;
      }).join("");
      const widthCount=Array.isArray(row.widths)?row.widths.reduce((n,w)=>n*w,1):0;
      const baseCost=Number(row.cost_yuan), baseMax=Number(row.possible_max_yuan);
      const priced=widthCount>0&&row.possible_max_yuan!=null&&Number.isFinite(baseMax)&&baseMax>=0&&Math.abs(baseCost-widthCount*2)<0.01;
      const cost=widthCount*100, maximum=priced?Math.round(baseMax*5000)/100:null;
      const topRate=priced?((maximum-cost)/cost*100):null;
      const shown=priced?'<p class="reliability-pick-row"><span>理论最高返还 '+yuan(maximum)+'</span><strong>最高净收益率 '+(topRate>=0?'+':'')+topRate.toFixed(1)+'%</strong></p>':'<p>理论返还及收益率待报价</p>';
      return `<details class="reliability-event reliability-combo reliability-row-fold">
        <summary title="展开组合与结算详情"><div class="reliability-row-main"><b title="各场方向以主队为准">${title || "组合资料不足"}</b>${shown}</div><i class="reliability-row-chevron" aria-hidden="true">›</i></summary>
        <div class="reliability-fold-body"><h4>组合与结算详情</h4><p>状态：${row.status || "观察/未达验收"}</p><p>${row.width_class || ""} · 模拟成本 ${yuan(cost)} · 理论最高 ${maximum==null?"N/A":yuan(maximum)}（非实兑）</p><p>实际返还 ${row.actual_return_yuan == null ? "待结算/N/A" : yuan(row.actual_return_yuan)}</p>${legs}<p>基本注 ${row.combo_count ?? "—"} · 参考报价 · 可能最低 ${row.possible_min_yuan == null ? "N/A" : yuan(row.possible_min_yuan)} · ROI ${row.roi || "N/A"}</p></div>
      </details>`;
    }).join("");
  }

  function renderCurrentGroups(current) {
    const empty = `<div class="reliability-empty">已验证可靠组：空。${current?.verified_empty_reason || "没有足够验证，不能标可靠或给出购票建议。"}</div>`;
    const block = ((current || {}).groups || {})["2"] || {};
    const mixed = block.observation_mixed_or_had || [];
    const hhad = block.observation_hhad || [];
    const more = [3, 4, 5].flatMap((legs) => ((((current || {}).groups || {})[String(legs)] || {}).observation_mixed_or_had || []).slice(0, 4));
    const rejected = (block.rejected || []).filter((row) => row.reason === "parlay_requires_at_least_one_single").slice(0, 8);
    const mixedBody = renderComboRows(mixed.concat(more));
    const hhadBody = renderComboRows(hhad);
    const rejectedBody = rejected.map((row) =>
      `<div class="reliability-event">${row.day} · ${(row.teams || []).join(" + ")} · 宽度 ${(row.widths || []).join("×")} · 拒绝：两场禁止2×2 / 须至少一场单选</div>`
    ).join("");
    if (!mixedBody && !hhadBody) {
      return empty + `<div class="reliability-empty">当日观察组合为空：缺玩法、概率或合法宽度时不编造组合。</div>` + (rejectedBody ? fold("已拒绝的观察配对", rejectedBody) : "");
    }
    return empty +
      `<h3>当日观察组合 · 真实球队、玩法、选项与参考SP</h3>` + (mixedBody || `<div class="reliability-empty">当日普通/混合观察组合为空</div>`) +
      fold("官方让球观察组合", hhadBody || `<div class="reliability-empty">当日让球观察组合为空</div>`) +
      (rejectedBody ? fold("已拒绝的观察配对", rejectedBody) : "");
  }

  function renderGroup(data) {
    const group = data.reliable_group || {};
    const current = data.current_day || {};
    const legal = group.legal_selectable || {};
    const one = group.legal_1x1 || {};
    const oneTwo = group.legal_1x2 || {};
    const twoOne = group.legal_2x1 || {};
    const mixed = group.legal_mixed_2 || {};
    const rejected = group.rejected_2x2_reference || {};
    const repro = group.reproduce_99 || {};
    const small = repro.had_double_ge90_homogeneous || {};
    const accept = legal.accept_90 || {};
    const rule = group.width_rule || data.rules?.width_rule || {};
    const parlays = group.parlays || {};
    const blocks = [
      card("合法同规则两场组", statsLine(legal) + `<p>有效日 ${legal.unique_days ?? "—"} · 拒绝2×2 ${legal.rejected_2x2 ?? rejected.n ?? "—"}</p><p class="reliability-status">${accept.passed ? "历史候选" : "未达90%验收"}</p>`),
      card("1×1 两场均单选", statsLine(one.groups) + `<p>成本 1 份 · ${(one.accept_90 || {}).passed ? "历史候选" : "未达标"}</p>`),
      card("1×2", statsLine(oneTwo.groups) + `<p>成本 2 份 · ${(oneTwo.accept_90 || {}).passed ? "历史候选" : "未达标"}</p>`),
      card("2×1", statsLine(twoOne.groups) + `<p>成本 2 份 · ${(twoOne.accept_90 || {}).passed ? "历史候选" : "未达标"}</p>`),
      card("两场混合宽度合计", statsLine(mixed.groups) + `<p>1×2 与 2×1 同成本，分栏另列 · ${(mixed.accept_90 || {}).passed ? "历史候选" : "未达标"}</p>`),
      card("99双向×双向风险对照", `<p>${repro.had_double_joint?.hits ?? "—"}/${repro.had_double_joint?.n ?? "—"} = ${pct(repro.had_double_joint?.rate)}</p><p>保本毛返还/成本 ≥ ${repro.break_even_gross_over_cost == null ? "—" : Number(repro.break_even_gross_over_cost).toFixed(4)}</p><p>ROI ${repro.roi || "N/A"} · 不可选可靠组</p>`),
      card("17/18 小样本", `<p>${small.hits ?? "—"}/${small.n ?? "—"} = ${pct(small.rate)} · 区间 ${interval(small.wilson95)}</p><p>覆盖 ${pct(small.coverage)} · 不得标已达90%</p>`),
    ];
    const parlayCards = [3, 4, 5].map((legs) => {
      const block = (parlays[String(legs)] || {}).legal || {};
      const acc = block.accept_90 || {};
      return card(`${legs}串1 合法组`, statsLine(block) + `<p>拒绝 ${block.rejected ?? "—"} · ROI ${block.roi || "N/A"}</p><p class="reliability-status">${acc.passed ? "历史候选" : "未达90%验收"}</p>`);
    });
    const classCards = Object.entries(group.cost_width_classes || {}).map(([name, block]) =>
      card(name, statsLine(block.groups) + `<p>成本 ${block.cost_units_each ?? "—"} 份 · ROI ${block.roi || "N/A"} · ${(block.accept_90 || {}).passed ? "历史候选" : "未达标"}</p>`)
    );
    $("reliabilityGroupPanel").innerHTML =
      renderCurrentGroups(current) +
      fold("历史诊断与规则", `<p class="reliability-note">2至5串1，每腿最多两选，每组至少一场单选。0.55不是可靠性，90%是研究目标。</p><div class="reliability-grid">${blocks.join("")}</div><div class="reliability-grid">${parlayCards.join("")}</div><h3>14类成本宽度</h3><div class="reliability-grid">${classCards.join("")}</div>`);
  }

  function renderSim(data) {
    const sim = data.simulation || {};
    const current = data.current_day || {};
    const legal = (data.reliable_group || {}).legal_selectable || {};
    const tickets = current.tickets_102 || {};
    const ticketHtml = ["A", "B", "C"].map((key) => {
      const row = tickets[key] || {};
      return `<div class="reliability-event"><b>102-${key}</b><p>${row.combination_text || ""} · ${ (row.widths || []).join("×") } · ${row.multiplier || "—"}倍 · 成本 ${yuan(row.cost_yuan)}</p><p>理论最高 ${yuan(row.theoretical_max_yuan)} · 可能最低 0 · 实际兑付 ${row.actual_paid_yuan == null ? "无/非实兑" : yuan(row.actual_paid_yuan)}</p><p>${row.note || ""} 理论最高不是实际返还。</p></div>`;
    }).join("");
    $("reliabilitySimBody").innerHTML =
      `<p>研究模拟 · 合成资金 · 已验证组为空 · ROI ${sim.roi || current.roi || "N/A"}</p>` +
      fold("模拟说明与匿名票据校验", `<p>${current.roi_reason || sim.reason || ""}</p><p>当前报价仅参考，真实锁定与结算分开。</p><p>历史样本 ${legal.n ?? "—"} 组，验收未通过。</p>${ticketHtml}`) +
      `<p><button type="button" class="desk-link" data-reliability-jump="team">对应可靠队</button> <button type="button" class="desk-link" data-reliability-jump="group">对应可靠组</button></p>`;
  }

  function showTab(tab) {
    document.querySelectorAll("[data-reliability-tab]").forEach((btn) => {
      const on = btn.dataset.reliabilityTab === tab;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
    $("reliabilityTeamPanel").hidden = tab !== "team";
    $("reliabilityGroupPanel").hidden = tab !== "group";
  }

  async function load() {
    if (cache) return cache;
    const response = await fetch("reliability.json", { cache: "no-store" });
    if (!response.ok) throw new Error("reliability snapshot missing");
    cache = await response.json();
    return cache;
  }

  async function activate(tab) {
    try {
      const data = await load();
      renderTeam(data);
      renderGroup(data);
      renderSim(data);
      showTab(tab || "team");
    } catch (err) {
      $("reliabilityTeamPanel").innerHTML = `<div class="reliability-empty">可靠性快照未就绪</div>`;
    }
  }

  document.querySelectorAll("[data-reliability-tab]").forEach((btn) => {
    btn.addEventListener("click", () => showTab(btn.dataset.reliabilityTab));
  });
  $("reliabilityToSim")?.addEventListener("click", () => {
    document.querySelector('[data-page="sim"]')?.click();
    $("reliabilityResearchPanel")?.scrollIntoView({ block: "start" });
  });
  $("reliabilityBackToWindow")?.addEventListener("click", () => {
    document.querySelector('[data-page="reliability"]')?.click();
  });
  document.addEventListener("click", (event) => {
    const jump = event.target.closest?.("[data-reliability-jump]");
    if (!jump) return;
    document.querySelector('[data-page="reliability"]')?.click();
    activate(jump.dataset.reliabilityJump);
  });
  load().then((data) => renderSim(data)).catch(() => {});
  window.ReliabilityUI = { activate };
})();
