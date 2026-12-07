"use client";

import {
  createContext,
  useContext,
  useState,
  useCallback,
  useRef,
  ReactNode,
} from "react";
import { MOCK_FORMULAS, MOCK_QUESTIONS } from "@/lib/mockData";
import { persistLanguage, resolveStoredLanguage } from "@/lib/language";
import { activeBrand } from "@/lib/brand";
import { AnswerFormat, DEFAULT_ANSWER_FORMAT, parseAnswerFormat } from "@/lib/answerFormat";

export const DEV_MODE = process.env.NEXT_PUBLIC_DEV_MODE === "true";

export type SessionState =
  | "idle"
  | "connecting"
  | "collecting_profile"
  | "questionnaire"
  | "generating_formulas"
  | "completed"
  | "customization"
  | "standby"
  | "awaiting_confirmation"
  | "asking_intensity"
  | "asking_perfume_name";

export type AgentState = "speaking" | "listening" | "thinking" | "idle" | "initializing";

export interface ProfileUpdate {
  field: string;
  value: string;
  profile_complete: boolean;
  missing_fields: string[];
}

export interface AnswerSaved {
  question_id: number;
  top_2: string[];
  bottom_2: string[];
}

export interface FormulaNote {
  name: string;
  ml: number;
  family?: string;
  description?: string;
  note_type?: string;
  priority?: string;
  // Jusqu'à 2 alternatives proposées par le LLM au moment de la génération — permet de
  // remplacer cette note dans l'écran de personnalisation sans repasser par une recherche.
  alternatives?: FormulaNote[];
}

export interface FormulaSize {
  target_ml: number;
  top_notes: FormulaNote[];
  heart_notes: FormulaNote[];
  base_notes: FormulaNote[];
  boosters: FormulaNote[];
}

export interface Formula {
  // Lylo — formule générée sur-mesure
  profile?: string;
  description?: string;
  score?: number;
  top_notes?: string[];
  heart_notes?: string[];
  base_notes?: string[];
  sizes?: {
    "10ml": FormulaSize;
    "30ml": FormulaSize;
    "50ml": FormulaSize;
  };
  // Ester — parfum sélectionné dans le catalogue
  source?: "catalog";
  brand?: string;
  name?: string;
  family?: string;
  match_reason?: string;
  image_url?: string;
  // Visuel d'ambiance généré à partir des notes de la formule (voir moodboard_service côté
  // back) — absent tant que la génération en arrière-plan n'est pas terminée.
  moodboard_image_url?: string | null;
}

export function isCatalogFormula(formula: Formula): boolean {
  return formula.source === "catalog";
}

export interface Choice {
  label: string;
  image: string;
}

export interface PendingClickAnswer {
  type: "questionnaire_top_2" | "questionnaire_bottom_2";
  question_id: number;
  values: string[];
  top_2?: string[];
}

export interface PendingPerfumeName {
  type: "perfume_name_submitted";
  name: string;
}

export interface Question {
  id: number;
  question: string;
  choices: Choice[];
}

export interface TranscriptMessage {
  id: string;
  sender: "agent" | "user";
  text: string;
  timestamp: number;
}

interface SessionData {
  session_id: string;
  room_name: string;
  token: string;
  livekit_url: string;
  identity: string;
}

interface SessionContextType {
  sessionData: SessionData | null;
  sessionState: SessionState;
  agentState: AgentState;
  profile: Record<string, string>;
  missingFields: string[];
  /** Mode Libre : notes prises par l'IA pour la création, et avancement (0-100). */
  freeNotes: string[];
  freeProgress: number;
  answers: AnswerSaved[];
  formulas: Formula[];
  // Référence en base de la formule sélectionnée (mode vocal) — remplie par select_formula
  // côté agent, utilisée pour l'envoi par mail à la demande (SendFormulaMailButton).
  formulaReference: string | null;
  /** Remplace la formule sélectionnée affichée (ex. note remplacée au clic sur la pyramide). */
  replaceSelectedFormula: (formula: Formula) => void;
  transcripts: TranscriptMessage[];
  questions: Question[];
  currentQuestionIndex: number;
  questionCount: number;
  agentName: string;
  hiddenChoices: string[];
  requestingEmail: boolean;
  devMode: boolean;
  noCreditsError: boolean;
  connectionError: boolean;
  clickSelectionMode: "top_2" | "bottom_2" | null;
  /** Format de réponse du questionnaire de la session (nb de choix, cadrage). */
  answerFormat: AnswerFormat;
  pendingClickAnswer: PendingClickAnswer | null;
  pendingPerfumeName: PendingPerfumeName | null;
  confirmationData: { question_id: number; top_2: string[]; bottom_2: string[] } | null;
  avatarDisabled: boolean;
  setConnectionError: (v: boolean) => void;
  startSession: () => Promise<void>;
  endSession: () => void;
  handleConnectionTimeout: () => void;
  setSessionState: (state: SessionState) => void;
  handleDataMessage: (payload: Uint8Array) => void;
  upsertTranscript: (msg: TranscriptMessage) => void;
  submitClickAnswer: (values: string[]) => void;
  clearPendingClickAnswer: () => void;
  submitPerfumeName: (name: string) => void;
  clearPendingPerfumeName: () => void;
}

const SessionContext = createContext<SessionContextType | null>(null);

const API_BASE = process.env.NEXT_PUBLIC_API_URL;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [sessionData, setSessionData] = useState<SessionData | null>(null);
  const [sessionState, setSessionState] = useState<SessionState>(DEV_MODE ? "completed" : "idle");
  const [profile, setProfile] = useState<Record<string, string>>({});
  const [missingFields, setMissingFields] = useState<string[]>([]);
  const [freeNotes, setFreeNotes] = useState<string[]>([]);
  const [freeProgress, setFreeProgress] = useState(0);
  const [answers, setAnswers] = useState<AnswerSaved[]>([]);
  const [formulas, setFormulas] = useState<Formula[]>(DEV_MODE ? MOCK_FORMULAS : []);
  const [formulaReference, setFormulaReference] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<TranscriptMessage[]>([]);
  const [questions, setQuestions] = useState<Question[]>(DEV_MODE ? MOCK_QUESTIONS : []);
  const questionsRef = useRef<Question[]>(questions);
  questionsRef.current = questions;
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [questionCount, setQuestionCount] = useState(DEV_MODE ? MOCK_QUESTIONS.length : 0);
  const [agentName, setAgentName] = useState("Rose");
  const [hiddenChoices, setHiddenChoices] = useState<string[]>([]);
  const [requestingEmail, setRequestingEmail] = useState(false);
  const [noCreditsError, setNoCreditsError] = useState(false);
  const [connectionError, setConnectionError] = useState(false);
  const [agentState, setAgentState] = useState<AgentState>("initializing");
  const isRetryingRef = useRef(false);
  const [clickSelectionMode, setClickSelectionMode] = useState<"top_2" | "bottom_2" | null>(null);
  const [answerFormat, setAnswerFormat] = useState<AnswerFormat>(DEFAULT_ANSWER_FORMAT);
  const [clickQuestionId, setClickQuestionId] = useState<number | null>(null);
  const [clickTop2Values, setClickTop2Values] = useState<string[]>([]);
  const [pendingClickAnswer, setPendingClickAnswer] = useState<PendingClickAnswer | null>(null);
  const [pendingPerfumeName, setPendingPerfumeName] = useState<PendingPerfumeName | null>(null);
  const [confirmationData, setConfirmationData] = useState<{ question_id: number; top_2: string[]; bottom_2: string[] } | null>(null);
  const [avatarDisabled, setAvatarDisabled] = useState(false);

  const startSession = useCallback(async () => {
    if (DEV_MODE) return;
    setSessionState("connecting");

    const language = resolveStoredLanguage();
    persistLanguage(language);
    const voice_gender =
      (localStorage.getItem("persona") as "female" | "male") || "female";
    setAgentName(voice_gender === "male" ? "Florian" : "Rose");
    const depth = localStorage.getItem("depth") || "1";
    const question_count = parseInt(depth, 10);
    setQuestionCount(question_count);
    const mode = localStorage.getItem("mode") || "guided";
    const input_mode = (localStorage.getItem("input_mode") as "voice" | "click") || "voice";
    const avatar = localStorage.getItem("avatar") !== "false";
    // Compte connecté (client ou membre de l'équipe) : rattache la session à son
    // propriétaire et décompte le quota du client côté back. L'email du visiteur,
    // lui, est saisi à la fin (modale "Recevoir par mail").
    let owner_email: string | null = null;
    try {
      owner_email = JSON.parse(localStorage.getItem("auth_user") || "null")?.email ?? null;
    } catch {
      owner_email = null;
    }

    const res = await fetch(`${API_BASE}/api/session/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language, voice_gender, question_count, mode, input_mode, brand: activeBrand.id, owner_email, avatar }),
    });

    if (res.status === 403) {
      setNoCreditsError(true);
      setSessionState("idle");
      return;
    }

    const data: SessionData = await res.json();
    setSessionData(data);
    setSessionState("collecting_profile");

    // Fetch questions for this session
    const sessionRes = await fetch(`${API_BASE}/api/session/${data.session_id}`);
    const sessionInfo = await sessionRes.json();
    if (sessionInfo.questions) {
      setQuestions(sessionInfo.questions);
      setQuestionCount(sessionInfo.questions.length);
    }
    setAnswerFormat(parseAnswerFormat(sessionInfo.answer_format));
  }, []);

  const handleDataMessage = useCallback((payload: Uint8Array) => {
    try {
      const event = JSON.parse(new TextDecoder().decode(payload));
      console.log("[LiveKit] data channel event:", event);

      switch (event.type) {
        case "profile_update":
          console.log("[LiveKit] profile_update →", event.field, "=", event.value, "| missing:", event.missing_fields);
          setProfile((prev) => ({
            ...prev,
            [event.field]: event.value,
          }));
          setMissingFields(event.missing_fields || []);
          if (typeof event.progress === "number") setFreeProgress(event.progress);
          break;

        case "free_chat_note":
          setFreeNotes((prev) => [...prev, event.text]);
          if (typeof event.progress === "number") setFreeProgress(event.progress);
          break;

        case "free_chat_note_update":
          // L'utilisateur a corrigé une info : la note est remplacée (rejoue l'animation d'écriture)
          setFreeNotes((prev) => prev.map((n, i) => (i === event.index ? event.text : n)));
          break;

        case "free_chat_note_delete":
          // Info démentie par l'utilisateur, sans remplacement : la ligne disparaît
          setFreeNotes((prev) => prev.filter((_, i) => i !== event.index));
          break;

        case "free_chat_progress":
          setFreeProgress(event.progress);
          break;

        case "state_change":
          console.log("[LiveKit] state_change →", event.state);
          setSessionState(event.state as SessionState);
          break;

        case "top_2_selected":
          console.log("[LiveKit] top_2_selected →", event.top_2);
          setHiddenChoices(event.top_2 || []);
          // Le choix est acté (oral ou clic) — les cartes redeviennent non cliquables
          // jusqu'à la prochaine étape qui les réactivera (step_asking_bottom_2).
          setClickSelectionMode(null);
          break;

        case "bottom_2_selected":
          console.log("[LiveKit] bottom_2_selected →", event.bottom_2);
          setClickSelectionMode(null);
          break;

        case "answer_saved": {
          console.log("[LiveKit] answer_saved → question_id:", event.question_id, "top_2:", event.top_2, "bottom_2:", event.bottom_2);
          setHiddenChoices([]);
          setConfirmationData(null);
          setSessionState("questionnaire");
          setAnswers((prev) => {
            return [
              ...prev.filter((a) => a.question_id !== event.question_id),
              {
                question_id: event.question_id,
                top_2: event.top_2,
                bottom_2: event.bottom_2,
              },
            ];
          });
          // L'index affiché est dérivé de la position réelle de la question
          // répondue dans la liste, pas d'un simple compteur — un compteur
          // aveugle dérive silencieusement si un événement est manqué/dupliqué.
          const answeredIndex = questionsRef.current.findIndex((q) => q.id === event.question_id);
          if (answeredIndex !== -1) {
            setCurrentQuestionIndex(answeredIndex + 1);
          }
          break;
        }

        case "formulas_generated":
          console.log("[LiveKit] formulas_generated →", event.formulas?.length, "formulas");
          // La génération des moodboards démarre déjà côté back, en tâche de fond, dès
          // POST /api/session/{id}/generate-formulas (voir _queue_moodboards côté sessions.py).
          setFormulas(event.formulas || []);
          setSessionState("completed");
          break;

        case "formula_selected":
          console.log("[LiveKit] formula_selected →", event.formula?.profile);
          setFormulas([event.formula]);
          if (event.reference) setFormulaReference(event.reference);
          setSessionState("customization");
          break;

        case "formula_updated":
          console.log("[LiveKit] formula_updated →", event.formula?.profile);
          setFormulas([event.formula]);
          break;

        case "agent_state":
          console.log("[LiveKit] agent_state →", event.state);
          setAgentState(event.state as AgentState);
          break;

        // Envoyés systématiquement (pas seulement en input_mode="click") — active les cartes
        // cliquables en plus de la réponse orale, voir ChoiceGrid.tsx. Le premier des deux
        // (clic ou réponse orale comprise par l'agent) qui arrive fait avancer la question.
        case "step_asking_top_2":
          console.log("[LiveKit] step_asking_top_2 → question_id:", event.question_id, "| clickSelectionMode → top_2");
          setClickSelectionMode("top_2");
          setClickQuestionId(event.question_id);
          break;

        case "step_asking_bottom_2":
          console.log("[LiveKit] step_asking_bottom_2 → question_id:", event.question_id, "| clickSelectionMode → bottom_2");
          setClickSelectionMode("bottom_2");
          setClickQuestionId(event.question_id);
          break;

        case "step_awaiting_confirmation":
          console.log("[LiveKit] step_awaiting_confirmation →", event.question_id, event.top_2, event.bottom_2);
          setConfirmationData({ question_id: event.question_id, top_2: event.top_2 || [], bottom_2: event.bottom_2 || [] });
          setSessionState("awaiting_confirmation");
          break;

        case "step_asking_intensity":
          console.log("[LiveKit] step_asking_intensity");
          setSessionState("asking_intensity");
          break;

        case "step_asking_perfume_name":
          console.log("[LiveKit] step_asking_perfume_name");
          setSessionState("asking_perfume_name");
          break;

        case "requesting_email":
          console.log("[LiveKit] requesting_email →", event.requesting_email);
          if (event.requesting_email) setRequestingEmail(true);
          break;

        case "avatar_disabled":
          console.log("[LiveKit] avatar_disabled →", event.reason ?? "disconnected");
          setAvatarDisabled(true);
          break;

        default:
          console.warn("[LiveKit] unknown event type:", event.type, event);
      }
    } catch {
      // ignore malformed messages
    }
  }, []);

  const submitClickAnswer = useCallback((values: string[]) => {
    if (clickSelectionMode === "top_2") {
      setClickTop2Values(values);
      setPendingClickAnswer({
        type: "questionnaire_top_2",
        question_id: clickQuestionId!,
        values,
      });
    } else if (clickSelectionMode === "bottom_2") {
      setPendingClickAnswer({
        type: "questionnaire_bottom_2",
        question_id: clickQuestionId!,
        values,
        top_2: clickTop2Values,
      });
      setClickTop2Values([]);
    }
    setClickSelectionMode(null);
  }, [clickSelectionMode, clickQuestionId, clickTop2Values]);

  const clearPendingClickAnswer = useCallback(() => {
    setPendingClickAnswer(null);
  }, []);

  const submitPerfumeName = useCallback((name: string) => {
    setPendingPerfumeName({ type: "perfume_name_submitted", name });
  }, []);

  const clearPendingPerfumeName = useCallback(() => {
    setPendingPerfumeName(null);
  }, []);

  const endSession = useCallback(() => {
    isRetryingRef.current = false;
    // Fire-and-forget : on nettoie en fond, pas besoin d'attendre
    if (sessionData?.session_id) {
      fetch(`${API_BASE}/api/session/${sessionData.session_id}`, {
        method: "DELETE",
        keepalive: true,
      });
    }
    setSessionData(null);
    setSessionState("idle");
    setProfile({});
    setMissingFields([]);
    setFreeNotes([]);
    setFreeProgress(0);
    setAnswers([]);
    setFormulas([]);
    setFormulaReference(null);
    setTranscripts([]);
    setQuestions([]);
    setCurrentQuestionIndex(0);
    setHiddenChoices([]);
    setRequestingEmail(false);
    setConnectionError(false);
    setAgentState("initializing");
    setClickSelectionMode(null);
    setClickQuestionId(null);
    setClickTop2Values([]);
    setPendingClickAnswer(null);
    setPendingPerfumeName(null);
    setConfirmationData(null);
  }, [sessionData]);

  const handleConnectionTimeout = useCallback(() => {
    if (!isRetryingRef.current) {
      console.log("[LiveKit] Timeout connexion — relance de la session...");
      isRetryingRef.current = true;
      endSession();
      isRetryingRef.current = true; // endSession remet à false, on remet à true
      startSession();
    } else {
      console.log("[LiveKit] Timeout après retry — abandon");
      isRetryingRef.current = false;
      setConnectionError(true);
      endSession();
    }
  }, [endSession, startSession]);

  const upsertTranscript = useCallback((msg: TranscriptMessage) => {
    setTranscripts((prev) => {
      const idx = prev.findIndex((m) => m.id === msg.id);
      if (idx >= 0) {
        const updated = [...prev];
        updated[idx] = { ...updated[idx], text: msg.text };
        return updated;
      }
      return [...prev, msg];
    });
  }, []);

  return (
    <SessionContext.Provider
      value={{
        sessionData,
        answerFormat,
        sessionState,
        agentState,
        profile,
        missingFields,
        freeNotes,
        freeProgress,
        answers,
        formulas,
        formulaReference,
        replaceSelectedFormula: (formula: Formula) => setFormulas([formula]),
        transcripts,
        questions,
        currentQuestionIndex,
        questionCount,
        agentName,
        hiddenChoices,
        requestingEmail,
        noCreditsError,
        connectionError,
        setConnectionError,
        devMode: DEV_MODE,
        clickSelectionMode,
        pendingClickAnswer,
        pendingPerfumeName,
        confirmationData,
        avatarDisabled,
        startSession,
        endSession,
        handleConnectionTimeout,
        setSessionState,
        handleDataMessage,
        upsertTranscript,
        submitClickAnswer,
        clearPendingClickAnswer,
        submitPerfumeName,
        clearPendingPerfumeName,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) {
    throw new Error("useSession must be used within a SessionProvider");
  }
  return context;
}
