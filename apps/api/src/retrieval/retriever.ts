import type { Pool } from "pg";
import { toVectorLiteral, type Embedder } from "./embeddings.js";

export interface Passage {
  source: string;
  title: string;
  heading: string;
  text: string;
  /** Reciprocal-rank-fusion score across keyword and vector search. */
  score: number;
  /** Cosine similarity from the vector search (null when embeddings are off or the chunk only matched by keywords). */
  similarity: number | null;
}

export interface Retriever {
  search(query: string, k?: number): Promise<Passage[]>;
}

interface Row {
  id: number;
  doc_id: string;
  doc_title: string;
  heading: string;
  content: string;
  similarity?: string | number;
}

export class PgRetriever implements Retriever {
  constructor(
    private readonly pool: Pool,
    private readonly embedder: Embedder | null,
  ) {}

  async search(query: string, k = 4): Promise<Passage[]> {
    // OR the query terms: a customer's question rarely contains every word of the answer.
    const keyword = await this.pool.query<Row>(
      `with q as (select replace(plainto_tsquery('english', $1)::text, '&', '|')::tsquery as query)
       select id, doc_id, doc_title, heading, content
         from chunks, q
        where numnode(q.query) > 0 and tsv @@ q.query
        order by ts_rank_cd(tsv, q.query) desc
        limit 10`,
      [query],
    );
    let vector: Row[] = [];
    if (this.embedder) {
      const [embedding] = await this.embedder.embed([query]);
      const result = await this.pool.query<Row>(
        `select id, doc_id, doc_title, heading, content, 1 - (embedding <=> $1::vector) as similarity
           from chunks
          where embedding is not null
          order by embedding <=> $1::vector
          limit 10`,
        [toVectorLiteral(embedding)],
      );
      vector = result.rows;
    }
    return fuse(keyword.rows, vector, k);
  }
}

export function fuse(keyword: Row[], vector: Row[], k: number): Passage[] {
  const byId = new Map<number, Passage>();
  const add = (rows: Row[], isVector: boolean) =>
    rows.forEach((row, rank) => {
      const passage = byId.get(row.id) ?? {
        source: row.doc_id,
        title: row.doc_title,
        heading: row.heading,
        text: row.content,
        score: 0,
        similarity: null,
      };
      passage.score += 1 / (60 + rank + 1);
      if (isVector && row.similarity !== undefined) passage.similarity = Number(row.similarity);
      byId.set(row.id, passage);
    });
  add(keyword, false);
  add(vector, true);
  return [...byId.values()].sort((a, b) => b.score - a.score).slice(0, k);
}
