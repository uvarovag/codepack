package ru.sber.cs.unified.support.chat.web;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;

@SpringBootTest
@AutoConfigureMockMvc
class OpenApiExportTest {
  @Autowired private MockMvc mockMvc;

  @Test
  void export() throws Exception {
    Path dir = Path.of(System.getProperty("openapi.out", "target/openapi"));
    Files.createDirectories(dir);
    for (String group : System.getProperty("openapi.groups", "ui").split(",")) {
      String body =
          mockMvc
              .perform(get("/v3/api-docs/" + group))
              .andReturn()
              .getResponse()
              .getContentAsString(StandardCharsets.UTF_8);
      Files.writeString(dir.resolve(group + ".json"), body);
    }
  }
}
