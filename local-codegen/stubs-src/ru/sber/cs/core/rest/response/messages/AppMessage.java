package ru.sber.cs.core.rest.response.messages;

import io.swagger.v3.oas.annotations.media.Schema;

/** Local stand-in of the platform class: same API, schema annotations as the stand publishes. */
@Schema(
    title = "Сообщение",
    description = "Сообщение",
    additionalProperties = Schema.AdditionalPropertiesValue.FALSE)
public class AppMessage {

  @Schema(title = "Семантика сообщения", description = "Семантика сообщения")
  private AppMessageSemantic semantic;

  @Schema(
      description = "Текст сообщения",
      example = "Текст сообщения",
      minLength = 1,
      maxLength = 255,
      pattern = "^.*$")
  private String message;

  @Schema(
      description = "Поле, к которому относится сообщение",
      example = "Поле, к которому относится сообщение",
      maxLength = 255,
      pattern = "^.*$",
      nullable = true)
  private String target;

  @Schema(
      description = "Подробный текст сообщения",
      example = "Подробный текст сообщения",
      maxLength = 512,
      pattern = "^.*$",
      nullable = true)
  private String description;

  public AppMessage() {}

  public static Builder builder() {
    return new Builder();
  }

  public AppMessageSemantic getSemantic() {
    return semantic;
  }

  public String getMessage() {
    return message;
  }

  public String getDescription() {
    return description;
  }

  public String getTarget() {
    return target;
  }

  public static class Builder {
    private final AppMessage instance = new AppMessage();

    public Builder() {}

    public Builder semantic(AppMessageSemantic semantic) {
      instance.semantic = semantic;
      return this;
    }

    public Builder message(String message) {
      instance.message = message;
      return this;
    }

    public Builder description(String description) {
      instance.description = description;
      return this;
    }

    public Builder target(String target) {
      instance.target = target;
      return this;
    }

    public AppMessage build() {
      return instance;
    }
  }
}
