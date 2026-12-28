import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { z } from "zod";
import { ChatService } from "./chat.service.js";

const ChatBody = z.object({
  conversationId: z.uuid().optional(),
  message: z.string().trim().min(1).max(1000),
  provider: z.enum(["anthropic", "openai", "mock"]).optional(),
});

@Controller()
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get("health")
  health() {
    return this.chat.health();
  }

  @Post("chat")
  post(@Body() body: unknown) {
    const parsed = ChatBody.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
    return this.chat.chat(parsed.data);
  }

  @Get("conversations/:id/steps")
  steps(@Param("id", ParseUUIDPipe) id: string) {
    return this.chat.steps(id);
  }
}
