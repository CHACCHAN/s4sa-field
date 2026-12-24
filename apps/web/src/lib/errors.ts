import { ApiRequestError } from "./api";

/** サーバーのエラーコードを、プレイヤーが次に何をすればよいか分かる文に置き換える。 */
const MESSAGES: Record<string, string> = {
  AI_NOT_CONFIGURED: "AIアシスタントは現在利用できません。",
  AI_UPSTREAM_ERROR: "AIアシスタントに接続できませんでした。少し待ってからお試しください。",
  AI_STREAM_ERROR: "AIの応答が途中で途切れました。もう一度送信してください。",
  AI_EMPTY_RESPONSE: "AIから返答がありませんでした。言い回しを変えてお試しください。",
  AUTHENTIK_NOT_CONFIGURED: "このサーバーではアカウントでのログインが設定されていません。",
  BALANCE_CONSTRAINT_VIOLATION:
    "カードが強すぎるため保存できません。「強さの目安」の指摘を確認してください。",
  CARD_NOT_FOUND: "カードが見つかりません。削除された可能性があります。",
  HOST_ONLY: "この操作は主催者だけが行えます。",
  INVALID_EFFECT_GRAPH: "効果のつなぎ方に誤りがあります。配線を確認してください。",
  INVALID_IMAGE_FORMAT: "この画像は読み込めません。PNG・JPEG・WebP・GIFをお使いください。",
  INVALID_PASSPHRASE: "合言葉は2〜64文字で入力してください。",
  MATCH_ALREADY_FINISHED: "この対戦はすでに終わっています。",
  MATCH_NOT_FOUND: "対戦が見つかりません。時間が経って終了した可能性があります。",
  NOT_ENOUGH_PLAYERS: "始めるには2人以上必要です。",
  PASSPHRASE_IN_USE: "その合言葉は使用中です。別の合言葉にしてください。",
  PAYLOAD_TOO_LARGE: "画像が大きすぎます。サイズを小さくしてお試しください。",
  PLAYERS_NOT_READY: "まだ準備のできていない参加者がいます。",
  RATE_LIMITED: "送信が続いたため制限中です。少し待ってからお試しください。",
  REGISTERED_USER_REQUIRED: "この操作にはアカウントでのログインが必要です。",
  ROOM_ALREADY_STARTED: "この部屋ではすでに対戦が始まっています。",
  ROOM_FULL: "この部屋は満員です。",
  ROOM_NOT_FOUND: "その合言葉の部屋は見つかりません。綴りを確認してください。",
  TEAMS_REQUIRED: "チーム戦では、両方のチームに1人以上必要です。",
  TOURNAMENT_ALREADY_STARTED: "この大会はすでに始まっています。",
  TOURNAMENT_FULL: "この大会は定員に達しました。",
  TOURNAMENT_NOT_OPEN: "この大会は参加受付を終了しました。",
  UNAUTHORIZED: "ログインの有効期限が切れました。もう一度ログインしてください。",
  VERSION_CONFLICT: "盤面が更新されていました。最新の状態を確認して選び直してください。",
};

export function describeError(err: unknown, fallback: string): string {
  if (err instanceof ApiRequestError) {
    return MESSAGES[err.code] ?? fallback;
  }
  if (err instanceof TypeError) {
    return "サーバーに接続できません。通信環境を確認してください。";
  }
  return fallback;
}
