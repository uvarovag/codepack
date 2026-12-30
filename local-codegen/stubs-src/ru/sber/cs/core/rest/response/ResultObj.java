package ru.sber.cs.core.rest.response;

import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Size;
import java.util.ArrayList;
import java.util.List;
import ru.sber.cs.core.rest.response.messages.AppMessage;

/** Local stand-in of the platform class: same API, schema annotations as the stand publishes. */
@Schema(
    title = "Упаковка для rest",
    description = "Упаковка объекта для rest ответа",
    additionalProperties = Schema.AdditionalPropertiesValue.FALSE)
public class ResultObj<T> {

  @ArraySchema(
      arraySchema = @Schema(title = "Сообщения", description = "Сообщения"),
      minItems = 0,
      maxItems = 999)
  private List<AppMessage> messages = new ArrayList<>();

  @Schema(
      title = "Кол-во объектов",
      description = "Общее кол-во объектов удовлетворяющих фильтру",
      minimum = "0",
      maximum = "9223372036854775807")
  private Long count;

  // The limits reach the document only when T is a collection; a single object stays a bare $ref.
  @Schema(title = "Объект данных", description = "Объект данных")
  @Size(min = 0, max = 9999)
  private T data;

  public ResultObj() {}

  public T getData() {
    return data;
  }

  public void setData(T data) {
    this.data = data;
  }

  public List<AppMessage> getMessages() {
    return messages;
  }

  public void setMessages(List<AppMessage> messages) {
    this.messages = messages;
  }

  public Long getCount() {
    return count;
  }

  public ResultObj<T> setCount(long count) {
    this.count = count;
    return this;
  }

  public ResultObj<T> addMessages(AppMessage... messages) {
    for (AppMessage message : messages) {
      this.messages.add(message);
    }
    return this;
  }

  public static <T> ResultObj<T> from(T data) {
    ResultObj<T> result = new ResultObj<>();
    result.data = data;
    return result;
  }
}
