
import { GoogleGenAI, Type } from "@google/genai";
import { NewsItem, HistoryEvent, QuizQuestion } from "../types";

// The API key is obtained exclusively from the environment variable as per security protocols.
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

const getFormattedToday = () => new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long' });

const generateId = (str: string) => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return `intel-${Math.abs(hash).toString(36)}`;
};

export const fetchCurrentAffairs = async (categoryFilter: string = "All", offset: number = 0): Promise<{ items: NewsItem[]; rawText: string }> => {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("API Key Missing: Please set GEMINI_API_KEY in your environment.");
  }
  const todayDate = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  
  // Reduced batch size to 30 for faster initial load time (TTFB)
  const prompt = `
    SCAN: UPSC/CDS/AFCAT 2026 Intelligence
    SCOPE: Batch ${offset}, Category: ${categoryFilter}
    REQ: 30 distinct strategic briefs. Focus: National Security, IR, Polity, Economy.
    
    FORMAT:
    ---
    TITLE: [Headline]
    CATEGORY: [Category]
    SUMMARY: [2-sentence exam-focused brief]
    DATE: ${todayDate}
    ---
  `;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: prompt,
      config: { 
        tools: [{ googleSearch: {} }],
        temperature: 0.1
      },
    });

    const text = response.text || "";
    const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const webSources = chunks.map((c: any) => c.web).filter(Boolean);

    const items: NewsItem[] = text.split('---').filter(part => part.includes('TITLE:')).map((part, index) => {
      const titleMatch = part.match(/TITLE:\s*(.*)/);
      const categoryMatch = part.match(/CATEGORY:\s*(.*)/);
      const summaryMatch = part.match(/SUMMARY:\s*(.*)/);
      const title = titleMatch ? titleMatch[1].trim() : "Tactical Update";

      return {
        id: generateId(title),
        title: title,
        category: (categoryMatch ? categoryMatch[1].trim() : "Miscellaneous") as any,
        summary: summaryMatch ? summaryMatch[1].trim() : "Gathering additional intelligence...",
        date: todayDate,
        sources: webSources.slice(index % 5, (index % 5) + 1),
      };
    });

    return { items, rawText: text };
  } catch (error) {
    console.error("Critical: Strategic Data Link Failure", error);
    throw error;
  }
};

export interface HistoryPackage {
  events: HistoryEvent[];
  significance: {
    summary: string;
    whyItMatters: string;
    examPillars: string[];
  };
}

export const fetchHistoryToday = async (): Promise<HistoryPackage> => {
  const todayDate = getFormattedToday();
  const prompt = `Return a JSON analysis of ${todayDate} for UPSC/CDS. Include 50 events and a strategic summary.`;
  
  try {
    const response = await ai.models.generateContent({
      // Switched to Flash for faster history loading as requested
      model: 'gemini-3-flash-preview',
      contents: prompt,
      config: { 
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            events: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  year: { type: Type.STRING },
                  description: { type: Type.STRING },
                  relevance: { type: Type.STRING },
                  category: { type: Type.STRING }
                },
                required: ["title", "year", "description", "relevance", "category"]
              }
            },
            significance: {
              type: Type.OBJECT,
              properties: {
                summary: { type: Type.STRING },
                whyItMatters: { type: Type.STRING },
                examPillars: { type: Type.ARRAY, items: { type: Type.STRING } }
              },
              required: ["summary", "whyItMatters", "examPillars"]
            }
          },
          required: ["events", "significance"]
        }
      },
    });
    const text = response.text || "";
    return JSON.parse(text.trim());
  } catch (error) { 
    return { 
      events: [], 
      significance: { 
        summary: "Data link intermittent.", 
        whyItMatters: "Unable to synthesize significance.", 
        examPillars: [] 
      } 
    }; 
  }
};

export const fetchDailyDrill = async (): Promise<QuizQuestion[]> => {
  const today = getFormattedToday();
  const prompt = `Generate 5 UPSC MCQs for ${today}. JSON format.`;
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              question: { type: Type.STRING },
              options: { type: Type.ARRAY, items: { type: Type.STRING } },
              correctAnswer: { type: Type.INTEGER },
              explanation: { type: Type.STRING }
            },
            required: ["question", "options", "correctAnswer", "explanation"]
          }
        }
      }
    });
    const text = response.text || "";
    return JSON.parse(text.trim()).map((q: any, i: number) => ({ id: `q-${Date.now()}-${i}`, ...q }));
  } catch (error) { return []; }
};

export const searchArchives = async (query: string, dateRange: string = 'Today'): Promise<NewsItem[]> => {
  const prompt = `Search: "${query}" (${dateRange}). Format: ---TITLE:...CATEGORY:...SUMMARY:...DATE:...---`;
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: prompt,
      config: { tools: [{ googleSearch: {} }] },
    });
    const text = response.text || "";
    return text.split('---').filter(part => part.includes('TITLE:')).map((part) => {
      const titleMatch = part.match(/TITLE:\s*(.*)/);
      const categoryMatch = part.match(/CATEGORY:\s*(.*)/);
      const summaryMatch = part.match(/SUMMARY:\s*(.*)/);
      const dateMatch = part.match(/DATE:\s*(.*)/);
      const title = titleMatch ? titleMatch[1].trim() : "Archive Intel";
      return {
        id: generateId(title),
        title: title,
        category: (categoryMatch ? categoryMatch[1].trim() : "Miscellaneous") as any,
        summary: summaryMatch ? summaryMatch[1].trim() : "Data retrieval...",
        date: dateMatch ? dateMatch[1].trim() : "Today",
        sources: [],
      };
    });
  } catch (error) { return []; }
};
