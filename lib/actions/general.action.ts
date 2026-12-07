"use server";

import { generateObject } from "ai";
import { google } from "@ai-sdk/google";

import { db } from "@/firebase/admin";
import { feedbackSchema, interviewExtractionSchema } from "@/constants";
import { getRandomInterviewCover } from "@/lib/utils";

const GEMINI_MODEL = "gemini-3.8-flash";

function formatTranscript(transcript: { role: string; content: string }[]) {
  return transcript
    .map(
      (sentence: { role: string; content: string }) =>
        `- ${sentence.role}: ${sentence.content}\n`
    )
    .join("");
}

async function generateFeedbackAnalysis(formattedTranscript: string) {
  const { object } = await generateObject({
    model: google(GEMINI_MODEL, {
      structuredOutputs: false,
    }),
    schema: feedbackSchema,
    prompt: `
        You are an AI interviewer analyzing a mock interview. Your task is to evaluate the candidate based on structured categories. Be thorough and detailed in your analysis. Don't be lenient with the candidate. If there are mistakes or areas for improvement, point them out.
        Transcript:
        ${formattedTranscript}

        Please score the candidate from 0 to 100 in the following areas. Do not add categories other than the ones provided:
        - **Communication Skills**: Clarity, articulation, structured responses.
        - **Technical Knowledge**: Understanding of key concepts for the role.
        - **Problem-Solving**: Ability to analyze problems and propose solutions.
        - **Cultural & Role Fit**: Alignment with company values and job role.
        - **Confidence & Clarity**: Confidence in responses, engagement, and clarity.
        `,
    system:
      "You are a professional interviewer analyzing a mock interview. Your task is to evaluate the candidate based on structured categories",
  });

  return object;
}

async function saveFeedbackRecord(params: {
  interviewId: string;
  userId: string;
  analysis: Awaited<ReturnType<typeof generateFeedbackAnalysis>>;
  feedbackId?: string;
}) {
  const { interviewId, userId, analysis, feedbackId } = params;

  const feedback = {
    interviewId,
    userId,
    totalScore: analysis.totalScore,
    categoryScores: analysis.categoryScores,
    strengths: analysis.strengths,
    areasForImprovement: analysis.areasForImprovement,
    finalAssessment: analysis.finalAssessment,
    createdAt: new Date().toISOString(),
  };

  const feedbackRef = feedbackId
    ? db.collection("feedback").doc(feedbackId)
    : db.collection("feedback").doc();

  await feedbackRef.set(feedback);
  return feedbackRef.id;
}

export async function createInterviewAndFeedback(params: {
  userId: string;
  transcript: { role: string; content: string }[];
}) {
  const { userId, transcript } = params;

  try {
    const formattedTranscript = formatTranscript(transcript);

    const [{ object }, feedbackAnalysis] = await Promise.all([
      generateObject({
        model: google(GEMINI_MODEL, {
          structuredOutputs: false,
        }),
        schema: interviewExtractionSchema,
        prompt: `
        Analyze this mock interview transcript and extract the interview metadata and questions asked during the session.
        Transcript:
        ${formattedTranscript}

        Instructions:
        - role: The target job role (default to "Software Developer" if not mentioned).
        - type: Must be one of "Technical", "Behavioral", or "Mixed" (default to "Mixed" if unclear).
        - level: Experience level such as "Entry", "Mid", or "Senior" (default to "Mid" if not mentioned).
        - techstack: List of technologies/frameworks/languages discussed (empty array if none).
        - questions: List of the mock interview questions asked by the assistant (exclude initial greeting/customization questions).
      `,
        system:
          "You extract structured mock interview metadata and asked questions from a voice interview transcript.",
      }),
      generateFeedbackAnalysis(formattedTranscript),
    ]);

    const interview = {
      role: object.role || "Software Developer",
      type: object.type || "Mixed",
      level: object.level || "Mid",
      techstack: object.techstack ?? [],
      questions: object.questions ?? [],
      userId,
      finalized: true,
      coverImage: getRandomInterviewCover(),
      createdAt: new Date().toISOString(),
    };

    const interviewRef = await db.collection("interviews").add(interview);

    const feedbackId = await saveFeedbackRecord({
      interviewId: interviewRef.id,
      userId,
      analysis: feedbackAnalysis,
    });

    return {
      success: true,
      interviewId: interviewRef.id,
      feedbackId,
    };
  } catch (error) {
    console.error("Error creating interview and feedback:", error);
    return { success: false };
  }
}

export async function createFeedback(params: CreateFeedbackParams) {
  const { interviewId, userId, transcript, feedbackId } = params;

  try {
    const formattedTranscript = formatTranscript(transcript);
    const analysis = await generateFeedbackAnalysis(formattedTranscript);
    const savedFeedbackId = await saveFeedbackRecord({
      interviewId,
      userId,
      analysis,
      feedbackId,
    });

    return { success: true, feedbackId: savedFeedbackId };
  } catch (error) {
    console.error("Error saving feedback:", error);
    return { success: false };
  }
}

export async function getInterviewById(id: string): Promise<Interview | null> {
  const interview = await db.collection("interviews").doc(id).get();

  return interview.data() as Interview | null;
}

export async function getFeedbackByInterviewId(
  params: GetFeedbackByInterviewIdParams
): Promise<Feedback | null> {
  const { interviewId, userId } = params;

  const querySnapshot = await db
    .collection("feedback")
    .where("interviewId", "==", interviewId)
    .where("userId", "==", userId)
    .limit(1)
    .get();

  if (querySnapshot.empty) return null;

  const feedbackDoc = querySnapshot.docs[0];
  return { id: feedbackDoc.id, ...feedbackDoc.data() } as Feedback;
}

export async function getLatestInterviews(
  params: GetLatestInterviewsParams
): Promise<Interview[] | null> {
  const { userId, limit = 20 } = params;

  const interviews = await db
    .collection("interviews")
    .orderBy("createdAt", "desc")
    .where("finalized", "==", true)
    .where("userId", "!=", userId)
    .limit(limit)
    .get();

  return interviews.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
  })) as Interview[];
}

export async function getInterviewsByUserId(
  userId: string
): Promise<Interview[] | null> {
  const interviews = await db
    .collection("interviews")
    .where("userId", "==", userId)
    .orderBy("createdAt", "desc")
    .get();

  return interviews.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
  })) as Interview[];
}
