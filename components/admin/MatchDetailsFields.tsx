import { SPORT_LABELS, type Match } from "@/types/match";
import { inputClass, labelClass } from "./styles";

/** ISO の日時を <input type="datetime-local"> の値(日本時間の "YYYY-MM-DDTHH:mm")にする */
function toJstLocal(iso: string): string {
  const d = new Date(Date.parse(iso) + 9 * 60 * 60 * 1000);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 16);
}

/**
 * 試合の情報の入力欄(種目・日時・大会名・ラウンド・チーム・会場)。
 * 「試合を作る」と「試合の情報を直す」で同じものを使う。match があればその値を最初に入れる
 */
export function MatchDetailsFields({ idPrefix, match }: { idPrefix: string; match?: Match }) {
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div>
        <label htmlFor={id("sport")} className={labelClass}>
          種目
        </label>
        <select
          id={id("sport")}
          name="sport"
          required
          defaultValue={match?.sport}
          className={inputClass}
        >
          {Object.entries(SPORT_LABELS).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={id("start")} className={labelClass}>
          開始日時(日本時間)
        </label>
        <input
          id={id("start")}
          name="startTime"
          type="datetime-local"
          required
          defaultValue={match ? toJstLocal(match.startTime) : undefined}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={id("tournament")} className={labelClass}>
          大会名
        </label>
        <input
          id={id("tournament")}
          name="tournamentName"
          required
          maxLength={60}
          placeholder="湘南ビーチバレー大会 2026"
          defaultValue={match?.tournamentName}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={id("round")} className={labelClass}>
          ラウンド(なくてもよい)
        </label>
        <input
          id={id("round")}
          name="round"
          maxLength={40}
          placeholder="準決勝A"
          defaultValue={match?.round}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={id("home")} className={labelClass}>
          チーム1
        </label>
        <input
          id={id("home")}
          name="home"
          required
          maxLength={40}
          defaultValue={match?.home.name}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={id("away")} className={labelClass}>
          チーム2
        </label>
        <input
          id={id("away")}
          name="away"
          required
          maxLength={40}
          defaultValue={match?.away.name}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={id("prefecture")} className={labelClass}>
          都道府県
        </label>
        <input
          id={id("prefecture")}
          name="prefecture"
          required
          maxLength={10}
          placeholder="神奈川"
          defaultValue={match?.venue.prefecture}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={id("venue")} className={labelClass}>
          会場
        </label>
        <input
          id={id("venue")}
          name="venue"
          required
          maxLength={40}
          placeholder="湘南海岸"
          defaultValue={match?.venue.name}
          className={inputClass}
        />
      </div>
    </div>
  );
}
