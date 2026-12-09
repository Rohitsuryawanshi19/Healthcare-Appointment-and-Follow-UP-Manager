const { GoogleGenAI, Type, HarmCategory, HarmBlockThreshold } = require('@google/genai');

// Model auto-tracks Google's current fast recommended model
const AI_MODEL = process.env.LLM_MODEL || 'gemini-flash-latest';

/**
 * Get configured GoogleGenAI SDK client
 */
function getGenAIClient() {
  const apiKey =
    process.env.GEMINI_API_KEY ||
    process.env.AI_API_KEY ||
    process.env.LLM_API_KEY;

  if (!apiKey) {
    return null;
  }

  return new GoogleGenAI({ apiKey });
}

const medicalSafetySettings = [
  { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
  { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
  { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
  { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
];

const preVisitResponseSchema = {
  type: Type.OBJECT,
  properties: {
    urgency: { type: Type.STRING, enum: ['Low', 'Medium', 'High'] },
    chiefComplaint: { type: Type.STRING },
    suggestedQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
    recommendedSpecialty: { type: Type.STRING },
    disclaimer: { type: Type.STRING },
  },
  required: ['urgency', 'chiefComplaint', 'suggestedQuestions', 'recommendedSpecialty', 'disclaimer'],
};

const postVisitResponseSchema = {
  type: Type.OBJECT,
  properties: {
    whatWasDiscussed: { type: Type.STRING },
    medicationSchedule: { type: Type.ARRAY, items: { type: Type.STRING } },
    importantInstructions: { type: Type.ARRAY, items: { type: Type.STRING } },
    followUpSteps: { type: Type.STRING },
    whenToSeekHelp: { type: Type.STRING },
    disclaimer: { type: Type.STRING },
  },
  required: [
    'whatWasDiscussed',
    'medicationSchedule',
    'importantInstructions',
    'followUpSteps',
    'whenToSeekHelp',
    'disclaimer',
  ],
};

const labReportSchema = {
  type: Type.OBJECT,
  properties: {
    documentType: { type: Type.STRING },
    reportDate: { type: Type.STRING },
    issuingFacility: { type: Type.STRING },
    parameters: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          value: { type: Type.STRING },
          unit: { type: Type.STRING },
          referenceRange: { type: Type.STRING },
          abnormalFlag: { type: Type.STRING },
          pageLocation: { type: Type.STRING },
        },
        required: ['name', 'value'],
      },
    },
    keyFindings: { type: Type.ARRAY, items: { type: Type.STRING } },
    summary: { type: Type.STRING },
    abnormalities: { type: Type.BOOLEAN },
    confidence: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
    reliable: { type: Type.BOOLEAN },
  },
  required: ['documentType', 'parameters', 'keyFindings', 'summary', 'abnormalities', 'confidence', 'reliable'],
};

const clinicalDocDraftSchema = {
  type: Type.OBJECT,
  properties: {
    draftSummary: { type: Type.STRING },
    chiefComplaint: { type: Type.STRING },
    historyOfPresentIllness: { type: Type.STRING },
    examination: { type: Type.STRING },
    assessmentDraft: { type: Type.STRING },
    planDraft: { type: Type.STRING },
    patientFriendlyExplanation: { type: Type.STRING },
    missingInformationQuestions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: [
    'draftSummary',
    'chiefComplaint',
    'historyOfPresentIllness',
    'examination',
    'assessmentDraft',
    'planDraft',
    'patientFriendlyExplanation',
    'missingInformationQuestions',
  ],
};

const defaultGenerationConfig = {
  temperature: 0.3,
  topP: 0.95,
  maxOutputTokens: 1024,
};

module.exports = {
  AI_MODEL,
  getGenAIClient,
  medicalSafetySettings,
  preVisitResponseSchema,
  postVisitResponseSchema,
  labReportSchema,
  clinicalDocDraftSchema,
  defaultGenerationConfig,
};
