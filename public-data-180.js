/* Compatibility adapter: incoming public identities and data timestamps only.
   Never restores source-system IDs/digests; no private metadata crosses the network. */
window.PublicData180 = {
  decode(doc) {
    if (!doc || typeof doc !== "object") return doc;
    const oldNames = {fixture_key:"official_match_id",forecast_key:"forecast_revision",data_time:"snapshot_id",source_time:"source_snapshot",public_display_verified:"public_display_snapshot"};
    const normalize = (o) => {
      if (Array.isArray(o)) return o.map(normalize);
      if (!o || typeof o !== "object") return o;
      let out={};
      for (const [k,v] of Object.entries(o)) out[oldNames[k] || k] = normalize(v);
      // Preserve existing atomic bundle guard: publication timestamp is unique and common
      // to the generated files. Generate compatible 64-hex value *locally*; not private hash.
      if (o.data_time && o.published_at) {
        const raw=new TextEncoder().encode(o.published_at);
        out.snapshot_digest=[...raw].map(b=>b.toString(16).padStart(2,"0")).join("").padEnd(64,"0").slice(0,64);
      }
      return out;
    };
    return normalize(doc);
  }
};
