"""Normalize crawled Vietnamese/English TFT names to CommunityDragon & Data Dragon IDs."""

from __future__ import annotations

import json
import re
import time
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal, Optional

import requests
from rapidfuzz import fuzz, process

CDRAGON_VI_URL = "https://raw.communitydragon.org/latest/cdragon/tft/vi_vn.json"
CDRAGON_EN_URL = "https://raw.communitydragon.org/latest/cdragon/tft/en_us.json"
DDRAGON_VERSIONS_URL = "https://ddragon.leagueoflegends.com/api/versions.json"
DDRAGON_BASE = "https://ddragon.leagueoflegends.com/cdn"

EntityKind = Literal["champion", "item", "trait", "augment"]

# Canonical TFT_Item_* mapping matching TFTCoat ItemSolver recipes
CANONICAL_ITEM_ID_REWRITES: dict[str, str] = {
    "da_bfsword": "TFT_Item_BFSword",
    "da_component_bfsword": "TFT_Item_BFSword",
    "da_recurvebow": "TFT_Item_RecurveBow",
    "da_component_recurvebow": "TFT_Item_RecurveBow",
    "da_needlesslylargerod": "TFT_Item_NeedlesslyLargeRod",
    "da_component_needlesslylargerod": "TFT_Item_NeedlesslyLargeRod",
    "da_tearofthegoddess": "TFT_Item_TearOfTheGoddess",
    "da_component_tearofthegoddess": "TFT_Item_TearOfTheGoddess",
    "da_chainvest": "TFT_Item_ChainVest",
    "da_component_chainvest": "TFT_Item_ChainVest",
    "da_negatroncloak": "TFT_Item_NegatronCloak",
    "da_component_negatroncloak": "TFT_Item_NegatronCloak",
    "da_giantsbelt": "TFT_Item_GiantsBelt",
    "da_component_giantsbelt": "TFT_Item_GiantsBelt",
    "da_sparringgloves": "TFT_Item_SparringGloves",
    "da_component_sparringgloves": "TFT_Item_SparringGloves",
    "da_spatula": "TFT_Item_Spatula",
    "da_component_spatula": "TFT_Item_Spatula",
    "da_fryingpan": "TFT_Item_FryingPan",
    "da_component_fryingpan": "TFT_Item_FryingPan",
    "da_giantslayer": "TFT_Item_MadredsBloodrazor",
    "tft_item_giantslayer": "TFT_Item_MadredsBloodrazor",
    "da_edgeofnight": "TFT_Item_GuardianAngel",
    "tft_item_edgeofnight": "TFT_Item_GuardianAngel",
    "da_redbuff": "TFT_Item_RapidFireCannon",
    "tft_item_rapidfirecannon": "TFT_Item_RapidFireCannon",
    "da_voidstaff": "TFT_Item_StatikkShiv",
    "tft_item_statikkshiv": "TFT_Item_StatikkShiv",
    "da_krakensfury": "TFT_Item_RunaansHurricane",
    "tft_item_runaanshurricane": "TFT_Item_RunaansHurricane",
    "da_nashorstooth": "TFT_Item_Leviathan",
    "tft_item_leviathan": "TFT_Item_Leviathan",
    "da_protectorsvow": "TFT_Item_FrozenHeart",
    "tft_item_frozenheart": "TFT_Item_FrozenHeart",
    "da_spiritvisage": "TFT_Item_Redemption",
    "tft_item_redemption": "TFT_Item_Redemption",
    "da_handofjustice": "TFT_Item_UnstableConcoction",
    "tft_item_unstableconcoction": "TFT_Item_UnstableConcoction",
    "da_sunfirecape": "TFT_Item_RedBuff",
    "tft_item_redbuff": "TFT_Item_RedBuff",
    "sunfire_cape": "TFT_Item_RedBuff",
    "da_steadfastheart": "TFT_Item_NightHarvester",
    "tft_item_nightharvester": "TFT_Item_NightHarvester",
    "da_evenshroud": "TFT_Item_SpectralGauntlet",
    "tft_item_spectralgauntlet": "TFT_Item_SpectralGauntlet",
    "da_strikersflail": "TFT_Item_PowerGauntlet",
    "tft_item_powergauntlet": "TFT_Item_PowerGauntlet",
    "da_tacticianscrown": "TFT_Item_ForceOfNature",
    "tft_item_forceofnature": "TFT_Item_ForceOfNature",
    "da_adaptivehelm": "TFT_Item_AdaptiveHelm",
    "da_archangelsstaff": "TFT_Item_ArchangelsStaff",
    "da_bloodthirster": "TFT_Item_Bloodthirster",
    "da_bluebuff": "TFT_Item_BlueBuff",
    "da_bramblevest": "TFT_Item_BrambleVest",
    "da_crownguard": "TFT_Item_Crownguard",
    "da_deathblade": "TFT_Item_Deathblade",
    "da_dragonsclaw": "TFT_Item_DragonsClaw",
    "da_gargoylestoneplate": "TFT_Item_GargoyleStoneplate",
    "da_guinsoosrageblade": "TFT_Item_GuinsoosRageblade",
    "da_hextechgunblade": "TFT_Item_HextechGunblade",
    "da_infinityedge": "TFT_Item_InfinityEdge",
    "da_ionicspark": "TFT_Item_IonicSpark",
    "da_jeweledgauntlet": "TFT_Item_JeweledGauntlet",
    "da_lastwhisper": "TFT_Item_LastWhisper",
    "da_morellonomicon": "TFT_Item_Morellonomicon",
    "da_quicksilver": "TFT_Item_Quicksilver",
    "da_rabadonsdeathcap": "TFT_Item_RabadonsDeathcap",
    "da_spearofshojin": "TFT_Item_SpearOfShojin",
    "da_steraksgage": "TFT_Item_SteraksGage",
    "da_thiefsgloves": "TFT_Item_ThiefsGloves",
    "da_titansresolve": "TFT_Item_TitansResolve",
    "da_warmogsarmor": "TFT_Item_WarmogsArmor",
}


def strip_accents(value: str) -> str:
    nfd = unicodedata.normalize("NFD", unicodedata.normalize("NFC", value))
    no_marks = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    return no_marks.replace("đ", "d").replace("Đ", "D")


def normalize_key(value: str) -> str:
    cleaned = strip_accents(value).lower().strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned


def normalize_compact(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", normalize_key(value))


def canonicalize_item_id(raw_id: str) -> str:
    low = raw_id.strip().lower()
    if low in CANONICAL_ITEM_ID_REWRITES:
        return CANONICAL_ITEM_ID_REWRITES[low]
    if low.startswith("da_") and not any(
        tag in low for tag in ("artifact", "emblem", "radiant", "19", "18")
    ):
        suffix = raw_id[3:]
        candidate = f"da_{suffix.lower()}"
        if candidate in CANONICAL_ITEM_ID_REWRITES:
            return CANONICAL_ITEM_ID_REWRITES[candidate]
        return f"TFT_Item_{suffix}"
    return raw_id


def _get_json_with_retry(url: str, timeout: int = 20, retries: int = 3) -> dict[str, Any]:
    last_err: Optional[Exception] = None
    for attempt in range(retries):
        try:
            resp = requests.get(url, timeout=timeout)
            resp.raise_for_status()
            return resp.json()
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            if attempt + 1 < retries:
                time.sleep(1.5 * (2**attempt))
    raise RuntimeError(f"Failed fetching {url}: {last_err}")


class CDragonMapper:
    """Maps Vietnamese/English names and image slugs to CommunityDragon & Data Dragon IDs."""

    def __init__(
        self,
        manual_aliases_path: Optional[Path] = None,
        fuzzy_cutoff: float = 82.0,
    ) -> None:
        self.fuzzy_cutoff = fuzzy_cutoff
        self.manual_aliases: dict[str, dict[str, str]] = {
            "items": {},
            "champions": {},
            "traits": {},
            "augments": {},
        }
        if manual_aliases_path and manual_aliases_path.exists():
            loaded = json.loads(manual_aliases_path.read_text(encoding="utf-8"))
            for section in ("items", "champions", "traits", "augments"):
                if isinstance(loaded.get(section), dict):
                    self.manual_aliases[section] = dict(loaded[section])

        self._exact: dict[EntityKind, dict[str, str]] = {
            "champion": {},
            "item": {},
            "trait": {},
            "augment": {},
        }
        self._compact: dict[EntityKind, dict[str, str]] = {
            "champion": {},
            "item": {},
            "trait": {},
            "augment": {},
        }
        self._fuzzy_choices: dict[EntityKind, dict[str, str]] = {
            "champion": {},
            "item": {},
            "trait": {},
            "augment": {},
        }
        self._display_names: dict[str, dict[str, str]] = {}

        self.stats: dict[EntityKind, dict[str, int]] = {
            k: {"total": 0, "mapped": 0, "unmapped": 0}
            for k in ("champion", "item", "trait", "augment")
        }
        self.unmapped: dict[EntityKind, set[str]] = {
            "champion": set(),
            "item": set(),
            "trait": set(),
            "augment": set(),
        }
        self._apply_manual_aliases()

    def _apply_manual_aliases(self) -> None:
        section_to_kind: list[tuple[str, EntityKind]] = [
            ("items", "item"),
            ("champions", "champion"),
            ("traits", "trait"),
            ("augments", "augment"),
        ]
        for section, kind in section_to_kind:
            for alias, target_id in self.manual_aliases.get(section, {}).items():
                cid = canonicalize_item_id(target_id) if kind == "item" else target_id
                self._register_key(kind, alias, cid, alias, alias, fuzzy=False)

    def _register_key(
        self,
        kind: EntityKind,
        raw_name: str,
        api_id: str,
        vi_name: str = "",
        en_name: str = "",
        fuzzy: bool = True,
    ) -> None:
        if not raw_name or not api_id:
            return
        k_norm = normalize_key(raw_name)
        k_comp = normalize_compact(raw_name)
        if k_norm and k_norm not in self._exact[kind]:
            self._exact[kind][k_norm] = api_id
        if k_comp and k_comp not in self._compact[kind]:
            self._compact[kind][k_comp] = api_id
        if fuzzy and k_norm and len(k_norm) >= 3 and k_norm not in self._fuzzy_choices[kind]:
            self._fuzzy_choices[kind][k_norm] = api_id
        if vi_name or en_name:
            prev = self._display_names.get(api_id, {})
            self._display_names[api_id] = {
                "vi": vi_name or prev.get("vi", api_id),
                "en": en_name or prev.get("en", api_id),
            }

    @classmethod
    def from_local_data(
        cls,
        champions: list[dict[str, str]],
        items: list[dict[str, str]],
        traits: list[dict[str, str]],
        augments: list[dict[str, str]],
        manual_aliases_path: Optional[Path] = None,
        fuzzy_cutoff: float = 82.0,
    ) -> "CDragonMapper":
        mapper = cls(manual_aliases_path=manual_aliases_path, fuzzy_cutoff=fuzzy_cutoff)
        for row in champions:
            cid = row["id"]
            vi = row.get("vi", row.get("name", cid))
            en = row.get("en", vi)
            for key in {cid, vi, en}:
                mapper._register_key("champion", key, cid, vi, en)
        for row in items:
            iid = canonicalize_item_id(row["id"])
            vi = row.get("vi", row.get("name", iid))
            en = row.get("en", vi)
            for key in {row["id"], iid, vi, en}:
                mapper._register_key("item", key, iid, vi, en)
        for row in traits:
            tid = row["id"]
            vi = row.get("vi", row.get("name", tid))
            en = row.get("en", vi)
            for key in {tid, vi, en}:
                mapper._register_key("trait", key, tid, vi, en)
        for row in augments:
            aid = row["id"]
            vi = row.get("vi", row.get("name", aid))
            en = row.get("en", vi)
            for key in {aid, vi, en}:
                mapper._register_key("augment", key, aid, vi, en)
        return mapper

    def load_remote(self) -> None:
        """Load CommunityDragon vi_vn + en_us and Riot Data Dragon Set 19 indices."""
        vi_bundle = _get_json_with_retry(CDRAGON_VI_URL)
        try:
            en_bundle = _get_json_with_retry(CDRAGON_EN_URL)
        except Exception:  # noqa: BLE001
            en_bundle = {}

        en_items_by_id = {
            it.get("apiName", ""): it.get("name", "")
            for it in en_bundle.get("items", [])
            if it.get("apiName")
        }

        # 1. Index CommunityDragon items (maps standard items + augments + emblems)
        for it in vi_bundle.get("items", []):
            api = it.get("apiName")
            name_vi = it.get("name") or ""
            if not api:
                continue
            name_en = en_items_by_id.get(api, name_vi)
            if "augment" in api.lower() or "heroaugment" in api.lower():
                self._register_key("augment", api, api, name_vi, name_en)
                if name_vi:
                    self._register_key("augment", name_vi, api, name_vi, name_en)
                if name_en:
                    self._register_key("augment", name_en, api, name_vi, name_en)
            else:
                cid = canonicalize_item_id(api)
                for key in {api, cid, name_vi, name_en}:
                    if key:
                        self._register_key("item", key, cid, name_vi, name_en)

        # 2. Index CommunityDragon sets (fallback for legacy/current traits & champs)
        for set_obj in sorted(
            vi_bundle.get("setData", []),
            key=lambda s: int(s.get("number") or 0),
            reverse=True,
        ):
            for ch in set_obj.get("champions", []):
                api = ch.get("apiName")
                name_vi = ch.get("name") or ""
                if api and name_vi:
                    self._register_key("champion", api, api, name_vi, name_vi)
                    self._register_key("champion", name_vi, api, name_vi, name_vi)
            for tr in set_obj.get("traits", []):
                api = tr.get("apiName")
                name_vi = tr.get("name") or ""
                if api and name_vi:
                    self._register_key("trait", api, api, name_vi, name_vi)
                    self._register_key("trait", name_vi, api, name_vi, name_vi)

        # 3. Overlay Riot Data Dragon Set 19 vi_VN + en_US so Set 19 IDs (DA_*19) win exact lookups
        try:
            versions = _get_json_with_retry(DDRAGON_VERSIONS_URL, timeout=10)
            latest_ver = versions[0]
            for file_name, kind in (
                ("tft-champion.json", "champion"),
                ("tft-trait.json", "trait"),
                ("tft-item.json", "item"),
                ("tft-augments.json", "augment"),
            ):
                vi_dict = _get_json_with_retry(
                    f"{DDRAGON_BASE}/{latest_ver}/data/vi_VN/{file_name}", timeout=10
                ).get("data", {})
                try:
                    en_dict = _get_json_with_retry(
                        f"{DDRAGON_BASE}/{latest_ver}/data/en_US/{file_name}", timeout=10
                    ).get("data", {})
                except Exception:  # noqa: BLE001
                    en_dict = {}

                for raw_id, entry in vi_dict.items():
                    vi_name = (entry.get("name") or "").strip()
                    en_name = ((en_dict.get(raw_id) or {}).get("name") or vi_name).strip()
                    target_id = canonicalize_item_id(raw_id) if kind == "item" else raw_id

                    # Prefer Set 19 DDragon champion/trait/augment keys over older CDragon sets
                    for key in {raw_id, target_id, vi_name, en_name}:
                        if not key:
                            continue
                        k_norm = normalize_key(key)
                        k_comp = normalize_compact(key)
                        self._exact[kind][k_norm] = target_id
                        self._compact[kind][k_comp] = target_id
                        if len(k_norm) >= 3:
                            self._fuzzy_choices[kind][k_norm] = target_id
                    if kind == "champion":
                        # Also index short tft19_<name> style
                        short_slug = re.sub(r"^(?:da_|tft\d*_)", "", raw_id.lower()).rstrip("0123456789")
                        if short_slug:
                            self._compact["champion"].setdefault(f"tft19{short_slug}", target_id)
                    self._display_names[target_id] = {
                        "vi": vi_name or target_id,
                        "en": en_name or vi_name or target_id,
                    }
        except Exception:  # noqa: BLE001
            pass

        # Re-apply manual overrides with highest precedence
        self._apply_manual_aliases()

    def _slug_from_img(self, img_src: str) -> str:
        if not img_src:
            return ""
        base = img_src.split("?")[0].rsplit("/", 1)[-1]
        stem = base.rsplit(".", 1)[0]
        # Strip vite content-hash suffixes like -1c06a54b
        stem = re.sub(r"-[0-9a-f]{6,12}$", "", stem, flags=re.IGNORECASE)
        return stem

    def resolve(
        self,
        kind: EntityKind,
        name: str,
        *,
        alt_name: str = "",
        img_src: str = "",
        dom_id: str = "",
        record_stats: bool = True,
    ) -> Optional[str]:
        if record_stats:
            self.stats[kind]["total"] += 1

        candidates = [c for c in (dom_id, name, alt_name, self._slug_from_img(img_src)) if c and c.strip()]
        for cand in candidates:
            if cand.startswith("loi-"):
                cand = cand[4:]
            k_norm = normalize_key(cand)
            if k_norm in self._exact[kind]:
                if record_stats:
                    self.stats[kind]["mapped"] += 1
                return self._exact[kind][k_norm]

            k_comp = normalize_compact(cand)
            if k_comp in self._compact[kind]:
                if record_stats:
                    self.stats[kind]["mapped"] += 1
                return self._compact[kind][k_comp]

            if kind == "item":
                c_canon = canonicalize_item_id(cand)
                if c_canon != cand:
                    if record_stats:
                        self.stats[kind]["mapped"] += 1
                    return c_canon

        # Fuzzy match via RapidFuzz WRatio
        choices = self._fuzzy_choices[kind]
        if choices:
            keys_list = list(choices.keys())
            for cand in [c for c in (name, alt_name) if c and c.strip()]:
                q = normalize_key(cand)
                best = process.extractOne(
                    q,
                    keys_list,
                    scorer=fuzz.WRatio,
                    score_cutoff=self.fuzzy_cutoff,
                )
                if best is not None:
                    matched_key = best[0]
                    if record_stats:
                        self.stats[kind]["mapped"] += 1
                    return choices[matched_key]

        if record_stats:
            self.stats[kind]["unmapped"] += 1
            label = name.strip() or alt_name.strip() or dom_id.strip() or img_src.strip()
            if label:
                self.unmapped[kind].add(label)
        return None

    def get_localized_name(self, api_id: str, fallback_vi: str, fallback_en: str = "") -> dict[str, str]:
        info = self._display_names.get(api_id)
        if info:
            return {
                "vi": fallback_vi or info.get("vi") or api_id,
                "en": fallback_en or info.get("en") or fallback_vi or api_id,
            }
        return {
            "vi": fallback_vi or api_id,
            "en": fallback_en or fallback_vi or api_id,
        }

    def build_report(self) -> dict[str, Any]:
        summary: dict[str, Any] = {}
        for kind, s in self.stats.items():
            total = s["total"]
            rate = round((s["mapped"] / total) * 100, 2) if total > 0 else 100.0
            summary[kind] = {**s, "hitRatePct": rate}
        return {
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "summary": summary,
            "unmapped": {
                "champions": sorted(self.unmapped["champion"]),
                "items": sorted(self.unmapped["item"]),
                "traits": sorted(self.unmapped["trait"]),
                "augments": sorted(self.unmapped["augment"]),
            },
        }

    def write_unmapped_report(self, path: Path) -> dict[str, Any]:
        report = self.build_report()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        return report
