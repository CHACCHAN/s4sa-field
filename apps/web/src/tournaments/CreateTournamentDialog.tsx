import type { TournamentFormat } from "@s4sa-field/shared";
import { type FormEvent, useState } from "react";
import { Button, Dialog, Field, INPUT_CLASS, Notice, Segmented } from "../components/ui";
import { FORMAT_LABELS } from "./labels";

const SIZES = [2, 4, 8, 16].map((value) => ({ value, label: `${value}人` }));
const FORMATS = (Object.keys(FORMAT_LABELS) as TournamentFormat[]).map((value) => ({
  value,
  label: FORMAT_LABELS[value],
}));

export interface NewTournament {
  name: string;
  format: TournamentFormat;
  maxParticipants: number;
}

export function CreateTournamentDialog({
  busy,
  error,
  onCreate,
  onClose,
}: {
  busy: boolean;
  error: string | null;
  onCreate: (input: NewTournament) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [format, setFormat] = useState<TournamentFormat>("single_elimination");
  const [maxParticipants, setMaxParticipants] = useState(4);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onCreate({ name: name.trim(), format, maxParticipants });
  };

  return (
    <Dialog label="大会をひらく" className="w-[min(32rem,calc(100vw-2rem))]" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-6">
        <h2 className="font-serif text-3xl font-medium">大会をひらく</h2>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Field label="大会名" htmlFor="tournament-name">
          <input
            id="tournament-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例: 冬至の杯"
            maxLength={64}
            className={INPUT_CLASS}
          />
        </Field>
        <div className="flex flex-wrap gap-4">
          <Segmented label="形式" value={format} options={FORMATS} onChange={setFormat} />
          <Segmented
            label="定員"
            value={maxParticipants}
            options={SIZES}
            onChange={setMaxParticipants}
          />
        </div>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="w-full"
          disabled={busy || !name.trim()}
        >
          この内容でひらく
        </Button>
      </form>
    </Dialog>
  );
}
