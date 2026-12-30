package ru.sber.cs.core.rest.response;

import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.List;
import ru.sber.cs.core.rest.response.messages.AppMessage;

/** Local stand-in of the platform class: same API, schema annotations as the stand publishes. */
@Schema(
    title = "Объект сообщений",
    description = "Объект для сообщений без данных",
    additionalProperties = Schema.AdditionalPropertiesValue.FALSE)
public class MessageObj {

  @ArraySchema(
      arraySchema = @Schema(title = "Сообщения", description = "Сообщения"),
      minItems = 0,
      maxItems = 999)
  private List<AppMessage> messages;

  public MessageObj() {}

  public MessageObj(List<AppMessage> messages) {
    this.messages = messages;
  }

  public List<AppMessage> getMessages() {
    return messages;
  }
}
